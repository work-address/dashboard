import { suite, test, timeout } from '@testdeck/mocha'
import { expect } from 'chai'
import { randomUUID } from 'crypto'

import { Project } from '@/entity/project'
import { SummaryEmailRecord } from '@/entity/summary-email-record'
import { TimeAgent } from '@/entity/time-agent'
import { User } from '@/entity/user'
import { IConfigParameters, IMailSettings } from '@/model/config'
import {
  ISummarySettings,
  SummaryKind,
  SummaryLanguage,
} from '@/model/summary-email'
import { UserRepository } from '@/repository/user-repository'
import { runPromise } from '@/service/effect-bridge'
import { SummaryEmailManager } from '@/service/summary-email-manager'
import { SummarySender } from '@/service/summary-sender'
import { UserManager } from '@/service/user-manager'
import { AbstractDatabaseIntegration } from '@/test/abstract-database.integration'
import { MailOutbox } from '@/test/fixture/mail-outbox'
import { ProjectFixture } from '@/test/fixture/project-fixture'
import { TimeFixture } from '@/test/fixture/time-fixture'

const at = (instant: string) => new Date(instant)

/**
 * The timed job (docs/summary-emails.md, "When it is sent" and "The timed
 * job"): each run sends the summaries that are due, once, and records what
 * became of each. Tokyo is nine hours ahead of UTC all year, so 8:00 there
 * is 23:00 UTC the evening before.
 */
@suite()
export class SummarySenderTest extends AbstractDatabaseIntegration {
  private sender: SummarySender
  private summaries: SummaryEmailManager
  private outbox: MailOutbox
  private projects: ProjectFixture
  private times: TimeFixture
  private config: IConfigParameters
  private savedSecret: string
  private savedMail: IMailSettings | null

  constructor() {
    super()
    this.sender = this.container.get('SummarySender')
    this.summaries = this.container.get('SummaryEmailManager')
    this.outbox = this.container.get('MailTransport')
    this.projects = this.container.get('ProjectFixture')
    this.times = this.container.get('TimeFixture')
    this.config = this.container.get('parameters')
    this.savedSecret = this.config.entitlementSecret
    this.savedMail = this.config.mail
  }

  async before() {
    await super.before()
    this.outbox.clear()
    // Self-hosted, where nothing is hidden: these days are long past.
    this.config.entitlementSecret = ''
  }

  async after() {
    this.config.entitlementSecret = this.savedSecret
    this.config.mail = this.savedMail
    await super.after()
  }

  /** A Google account that owns a project, with kinds ticked at a moment. */
  private async owner(
    tickedAt: string | null,
    timeZone = 'Asia/Tokyo',
    language: SummaryLanguage = 'en',
    kinds: SummaryKind[] = ['daily'],
  ): Promise<{ owner: User; project: Project }> {
    const created = await this.userFixture.createGoogleUser()

    created.name = 'Olga Owner'

    const owner = await runPromise(
      this.container.get<UserManager>('UserManager').saveSingle(created),
    )
    const project = await this.projects.createPersonal(owner, 60)

    project.title = 'Website redesign'
    project.user = owner
    await this.conn.getRepository(Project).save(project)

    if (tickedAt) {
      await this.summaries.save(
        owner,
        { kinds, timeZone, language },
        at(tickedAt),
      )
    }

    return { owner, project }
  }

  /** What an account chose on the tab, set as it is stored. */
  private settings(user: User, settings: ISummarySettings) {
    return this.container
      .get<UserRepository>('UserRepository')
      .changeSummaryEmails(user.id, () => settings)
  }

  private track(project: Project, author: User, from: string, minutes = 60) {
    const start = Date.parse(from)

    return this.times.create(
      project,
      new Date(start),
      new Date(start + minutes * 60000),
      author,
    )
  }

  /** What the table holds for an owner, oldest day first. */
  private async records(owner: User) {
    const rows = await this.conn
      .getRepository(SummaryEmailRecord)
      .find({ where: { userId: owner.id }, order: { firstDay: 'ASC' } })

    return rows.map(({ kind, firstDay, outcome }) =>
      [kind, firstDay, outcome].join(' '),
    )
  }

  @test()
  @timeout(10000)
  async aTickedDailyLeavesAtEightOnTheOwnersClockAndOnce() {
    const { owner, project } = await this.owner('2026-11-09T00:00:00Z')

    // Noon on Tuesday 10 November in Tokyo.
    await this.track(project, owner, '2026-11-10T03:00:00Z')

    // A minute before 8:00 on the 11th there, the 10th is not due.
    await this.sender.run(at('2026-11-10T22:59:00Z'))
    expect(this.outbox.sent).to.have.length(0)

    expect(await this.sender.run(at('2026-11-10T23:00:00Z'))).to.include({
      sent: 1,
    })
    expect(this.outbox.sent).to.have.length(1)

    const [mail] = this.outbox.sent

    expect(mail.to).to.equal(owner.address)
    expect(mail.subject).to.equal('Daily summary: Tuesday, November 10')
    expect(mail.text).to.include(
      [
        'People  1 hr',
        'Agents  0 min',
        '',
        'Website redesign  1 hr',
        '  Olga Owner  1 hr',
        '',
        'Open the Dashboard',
        `https://app.example.com/?from=2026-11-10&to=2026-11-10&projects=${project.id}`,
        '',
        'Read at 8:00 AM on November 11, Asia/Tokyo time.',
        'The Dashboard has anything recorded since.',
        '',
        'You get this because “Daily summary” is ticked in your Work Address settings.',
        'Stop the daily summary',
      ].join('\n'),
    )
    expect(mail.text.split('\n').slice(-3)).to.deep.equal([
      'Email settings',
      'https://app.example.com/settings?tab=emails',
      '',
    ])
    expect(mail.text).to.not.include('test email')
    expect(mail.html).to.include(
      'You get this because “Daily summary” is ticked in your Work Address settings.',
    )

    // Ten minutes on, and the next evening before 8:00: it went once.
    await this.sender.run(at('2026-11-10T23:10:00Z'))
    await this.sender.run(at('2026-11-11T22:50:00Z'))
    expect(this.outbox.sent).to.have.length(1)
    expect(await this.records(owner)).to.deep.equal([
      // The 9th was due when the job first ran, and had nothing on it.
      'daily 2026-11-09 nothing',
      'daily 2026-11-10 sent',
    ])
  }

  /** As a mail server that is down would: every send of a run is refused. */
  private mailDown() {
    this.outbox.refuseNext(
      Object.assign(new Error('Connection refused'), { code: 'ECONNECTION' }),
    )
  }

  @test()
  @timeout(10000)
  async aNewTickStartsWithTheNextSummaryDue() {
    // Ticked at half past eight in Tokyo on the 11th: the 10th was already
    // due by then.
    const { owner, project } = await this.owner('2026-11-10T23:30:00Z')

    await this.track(project, owner, '2026-11-10T03:00:00Z')
    await this.track(project, owner, '2026-11-11T03:00:00Z')

    await this.sender.run(at('2026-11-10T23:40:00Z'))
    await this.sender.run(at('2026-11-11T22:50:00Z'))
    expect(this.outbox.sent).to.have.length(0)
    // Nothing was owed for it, so nothing is recorded as missed either.
    expect(await this.records(owner)).to.deep.equal([])

    await this.sender.run(at('2026-11-11T23:00:00Z'))
    expect(this.outbox.sent.map((mail) => mail.subject)).to.deep.equal([
      'Daily summary: Wednesday, November 11',
    ])
  }

  @test()
  @timeout(10000)
  async aDayWithNothingTrackedSendsNothingAndAgentTimeCountsAsTracked() {
    // Ticked half an hour after the 9th's summary was due in Tokyo, so the
    // 10th's is the first one owed.
    const { owner, project } = await this.owner('2026-11-09T23:30:00Z')
    const other = await this.owner('2026-11-09T23:30:00Z')

    // Only an agent worked for the first owner on the 10th; nobody did for
    // the second.
    await this.conn.getRepository(TimeAgent).save({
      runKey: randomUUID().split('-').join(''),
      userId: owner.id,
      projectId: project.id,
      agentId: randomUUID(),
      product: 'claude-code',
      status: 'completed',
      surface: 'cli',
      sourceInstanceId: randomUUID(),
      sourceSessionId: 'summary',
      sourceRunId: randomUUID(),
      sourceAgentId: 'root',
      fromAt: at('2026-11-10T03:00:00Z'),
      toAt: at('2026-11-10T03:30:00Z'),
      prompt: null,
      segments: [
        {
          state: 'running',
          fromAt: '2026-11-10T03:00:00Z',
          toAt: '2026-11-10T03:30:00Z',
          evidence: 'summary',
        },
      ],
      measurement: {
        coverage: 'run',
        mode: 'timer',
        waitCoverage: 'none',
        liveness: false,
        provisional: false,
        qualification: 'unqualified',
        normalizerRevision: 1,
        adapterVersion: '0',
        runtimeVersion: '0',
        schemaVersion: 1,
      },
    })

    expect(await this.sender.run(at('2026-11-10T23:00:00Z'))).to.include({
      sent: 1,
      nothing: 1,
    })
    expect(this.outbox.sent.map((mail) => mail.to)).to.deep.equal([
      owner.address,
    ])
    expect(this.outbox.sent[0].text).to.include('Agents  30 min')
    expect(await this.records(other.owner)).to.deep.equal([
      'daily 2026-11-10 nothing',
    ])
    // And nothing is tried again for a day that had nothing.
    expect(await this.sender.run(at('2026-11-10T23:10:00Z'))).to.include({
      sent: 0,
      nothing: 0,
    })
  }

  @test()
  @timeout(10000)
  async aSummaryThatCannotGoOutIsTriedAgainOnEachRunForADay() {
    const { owner, project } = await this.owner('2026-11-09T23:30:00Z')

    await this.track(project, owner, '2026-11-10T03:00:00Z')
    await this.track(project, owner, '2026-11-11T03:00:00Z')

    this.mailDown()
    expect(await this.sender.run(at('2026-11-10T23:00:00Z'))).to.include({
      sent: 0,
      failed: 1,
    })
    expect(await this.records(owner)).to.deep.equal([])
    // A failed send never unticks the checkbox.
    expect((await this.summaries.state(owner)).kinds[0]).to.include({
      ticked: true,
    })

    // Ten minutes later the mail server is back.
    expect(await this.sender.run(at('2026-11-10T23:10:00Z'))).to.include({
      sent: 1,
    })
    expect(this.outbox.sent[0].subject).to.equal(
      'Daily summary: Tuesday, November 10',
    )
    // Read when it went, not when it was first due.
    expect(this.outbox.sent[0].text).to.include(
      'Read at 8:10 AM on November 11, Asia/Tokyo time.',
    )

    // The next day it stays down through every run until the 12th's is due.
    for (const run of ['2026-11-11T23:00:00Z', '2026-11-12T22:50:00Z']) {
      this.mailDown()
      await this.sender.run(at(run))
    }
    this.outbox.clear()

    // Then the 11th's day to be sent is over: it is missed, and the 12th,
    // which had nothing tracked, is its own matter.
    expect(await this.sender.run(at('2026-11-12T23:00:00Z'))).to.include({
      sent: 0,
      missed: 1,
      nothing: 1,
    })
    expect(await this.records(owner)).to.deep.equal([
      'daily 2026-11-10 sent',
      'daily 2026-11-11 missed',
      'daily 2026-11-12 nothing',
    ])
  }

  @test()
  @timeout(10000)
  async aServerThatWasDownForDaysSendsOneDailyOnItsReturn() {
    const { owner, project } = await this.owner('2026-11-05T00:00:00Z')

    for (const noon of [
      '2026-11-07T03:00:00Z',
      '2026-11-08T03:00:00Z',
      '2026-11-09T03:00:00Z',
    ]) {
      await this.track(project, owner, noon)
    }

    // The first run in days, in the afternoon of the 10th in Tokyo.
    expect(await this.sender.run(at('2026-11-10T06:00:00Z'))).to.include({
      sent: 1,
      missed: 1,
    })
    expect(this.outbox.sent.map((mail) => mail.subject)).to.deep.equal([
      'Daily summary: Monday, November 9',
    ])
    expect(await this.records(owner)).to.deep.equal([
      'daily 2026-11-08 missed',
      'daily 2026-11-09 sent',
    ])
  }

  @test()
  @timeout(10000)
  async twoProcessesRunningAtOnceSendASummaryOnce() {
    const { owner, project } = await this.owner('2026-11-09T23:30:00Z')

    await this.track(project, owner, '2026-11-10T03:00:00Z')

    const runs = await Promise.all([
      this.sender.run(at('2026-11-10T23:00:00Z')),
      this.sender.run(at('2026-11-10T23:00:00Z')),
      this.sender.run(at('2026-11-10T23:00:00Z')),
    ])

    // One run does the work; the others find it taken and leave it.
    expect(runs.filter((run) => run === null)).to.have.length(2)
    expect(this.outbox.sent).to.have.length(1)
    // The lock is given back: the next run is not shut out.
    expect(await this.sender.run(at('2026-11-10T23:10:00Z'))).to.not.equal(null)
  }

  @test()
  @timeout(10000)
  async aSummaryIsInItsOwnersLanguageOnItsOwnersCalendar() {
    // Pago Pago is eleven hours behind UTC: 8:00 there is 19:00 UTC.
    const { owner, project } = await this.owner(
      '2026-11-09T00:00:00Z',
      'Pacific/Pago_Pago',
      'ru',
    )
    // The owner of the first test's kind, in Tokyo, beside them.
    const tokyo = await this.owner('2026-11-09T00:00:00Z')

    // 05:00 UTC on the 11th is 18:00 on the 10th in Pago Pago and 14:00 on
    // the 11th in Tokyo.
    await this.track(project, owner, '2026-11-11T05:00:00Z')
    await this.track(tokyo.project, tokyo.owner, '2026-11-11T05:00:00Z')

    await this.sender.run(at('2026-11-11T19:00:00Z'))

    const mail = this.outbox.sent.find((sent) => sent.to === owner.address)!

    expect(mail.subject).to.equal('Ежедневная сводка: вторник, 10 ноября')
    expect(mail.text).to.include('Люди  1 ч')
    expect(mail.text).to.include(
      'Вы получаете это письмо, потому что в настройках Work Address отмечена «Ежедневная сводка».',
    )
    expect(mail.html).to.include('<html lang="ru">')
    // Tokyo's 11th is not due before 23:00 UTC.
    expect(
      this.outbox.sent.filter((sent) => sent.to === tokyo.owner.address),
    ).to.have.length(0)

    await this.sender.run(at('2026-11-11T23:00:00Z'))
    expect(
      this.outbox.sent
        .filter((sent) => sent.to === tokyo.owner.address)
        .map((sent) => sent.subject),
    ).to.deep.equal(['Daily summary: Wednesday, November 11'])
  }

  @test()
  @timeout(10000)
  async everyTryAtOneSummaryCarriesTheSameKey() {
    const { owner, project } = await this.owner('2026-11-09T23:30:00Z')

    await this.track(project, owner, '2026-11-10T03:00:00Z')
    await this.sender.run(at('2026-11-10T23:00:00Z'))
    // As after a crash between the send and its record.
    await this.conn
      .getRepository(SummaryEmailRecord)
      .delete({ userId: owner.id })
    await this.sender.run(at('2026-11-10T23:10:00Z'))

    expect(this.outbox.sent).to.have.length(2)
    for (const mail of this.outbox.sent) {
      // A long header is folded onto a second line on its way out.
      expect(mail.raw.split(/\n[ \t]+/).join(' ')).to.include(
        `Resend-Idempotency-Key: summary-daily-${owner.id}-2026-11-10`,
      )
    }
  }

  @test()
  @timeout(10000)
  async onlyATickedOwnerWithAProvenAddressOnAServerWithMailGetsOne() {
    const unticked = await this.owner(null)
    const wallet = await this.userFixture.createUser()
    const ticked = await this.owner('2026-11-09T23:30:00Z')

    // A wallet account whose profile email nobody has confirmed: its ticks
    // may stay from when it was, and nothing goes to the address.
    const walletProject = await this.projects.createPersonal(wallet, 60)

    await this.settings(wallet, {
      since: { daily: '2026-11-09T12:00:00.000Z' },
      timeZone: 'Asia/Tokyo',
      language: 'en',
    })
    for (const [project, author] of [
      [unticked.project, unticked.owner],
      [walletProject, wallet],
      [ticked.project, ticked.owner],
    ] as const) {
      await this.track(project, author, '2026-11-10T03:00:00Z')
    }

    // No mail set up: nothing is sent, and nothing is held against anyone.
    this.config.mail = null
    expect(await this.sender.run(at('2026-11-10T23:00:00Z'))).to.deep.equal({
      sent: 0,
      nothing: 0,
      missed: 0,
      failed: 0,
    })
    expect(await this.records(ticked.owner)).to.deep.equal([])

    this.config.mail = this.savedMail
    // An owner with no proven address is passed over, and is no failure:
    // the run has nothing to say of them, now or on any later run.
    expect(await this.sender.run(at('2026-11-10T23:10:00Z'))).to.deep.equal({
      sent: 1,
      nothing: 0,
      missed: 0,
      failed: 0,
    })
    expect(await this.records(wallet)).to.deep.equal([])
    expect(this.outbox.sent.map((mail) => mail.to)).to.deep.equal([
      ticked.owner.address,
    ])
  }

  /** "Status lines": the last summary sent, and what became of the latest period. */
  @test()
  @timeout(10000)
  async theTabIsToldWhatWasLastSentAndWhatBecameOfTheLatestPeriod() {
    const { owner, project } = await this.owner('2026-11-09T23:30:00Z')
    const daily = async () => (await this.summaries.state(owner)).kinds[0]

    await this.track(project, owner, '2026-11-10T03:00:00Z')
    expect(await daily()).to.deep.equal({
      kind: 'daily',
      ticked: true,
      blockedBy: null,
      lastSentAt: null,
      latest: null,
    })

    await this.sender.run(at('2026-11-10T23:05:00Z'))
    expect(await daily()).to.deep.equal({
      kind: 'daily',
      ticked: true,
      blockedBy: null,
      lastSentAt: '2026-11-10T23:05:00.000Z',
      latest: {
        firstDay: '2026-11-10',
        lastDay: '2026-11-10',
        outcome: 'sent',
      },
    })

    // Nothing is tracked on the 11th.
    await this.sender.run(at('2026-11-11T23:00:00Z'))
    expect(await daily()).to.deep.equal({
      kind: 'daily',
      ticked: true,
      blockedBy: null,
      lastSentAt: '2026-11-10T23:05:00.000Z',
      latest: {
        firstDay: '2026-11-11',
        lastDay: '2026-11-11',
        outcome: 'nothing',
      },
    })
  }

  @test()
  @timeout(10000)
  async aWeeklyLeavesOnMondayAboutMondayToSunday() {
    // Ticked on Monday the 9th at 9:00 in Tokyo, after that morning's 8:00.
    const { owner, project } = await this.owner(
      '2026-11-09T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['weekly'],
    )

    // Tuesday the 10th and Saturday the 14th, at noon in Tokyo.
    await this.track(project, owner, '2026-11-10T03:00:00Z')
    await this.track(project, owner, '2026-11-14T03:00:00Z')

    // Every morning of the week, and a minute before 8:00 on Monday the
    // 16th: nothing.
    for (const run of ['2026-11-12T23:00:00Z', '2026-11-15T22:59:00Z']) {
      await this.sender.run(at(run))
    }
    expect(this.outbox.sent).to.have.length(0)

    expect(await this.sender.run(at('2026-11-15T23:00:00Z'))).to.include({
      sent: 1,
    })

    const [mail] = this.outbox.sent

    expect(mail.subject).to.equal('Weekly summary: November 9 to 15')
    expect(mail.text).to.include(
      [
        'Weekly summary',
        'November 9 to 15',
        '',
        'People  2 hr',
        'Agents  0 min',
        '',
        'Website redesign  2 hr',
        '  Olga Owner  2 hr',
        '',
        'Open the Dashboard',
        `https://app.example.com/?from=2026-11-09&to=2026-11-15&projects=${project.id}`,
      ].join('\n'),
    )
    expect(mail.text).to.include(
      'You get this because “Weekly summary” is ticked in your Work Address settings.',
    )

    // It went once, however often the job runs that week.
    await this.sender.run(at('2026-11-15T23:10:00Z'))
    await this.sender.run(at('2026-11-18T05:00:00Z'))
    expect(this.outbox.sent).to.have.length(1)
    expect(await this.records(owner)).to.deep.equal(['weekly 2026-11-09 sent'])
  }

  @test()
  @timeout(10000)
  async aMonthlyLeavesOnTheFirstAboutTheMonthBefore() {
    const { owner, project } = await this.owner(
      '2026-11-05T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['monthly'],
    )

    await this.track(project, owner, '2026-11-10T03:00:00Z')
    await this.track(project, owner, '2026-11-30T03:00:00Z', 30)
    // The 1st of December in Tokyo, which is not November's.
    await this.track(project, owner, '2026-11-30T16:00:00Z')

    await this.sender.run(at('2026-11-30T22:59:00Z'))
    expect(this.outbox.sent).to.have.length(0)

    // 8:00 on 1 December in Tokyo.
    expect(await this.sender.run(at('2026-11-30T23:00:00Z'))).to.include({
      sent: 1,
    })

    const [mail] = this.outbox.sent

    expect(mail.subject).to.equal('Monthly summary: November 2026')
    expect(mail.text).to.include('People  1 hr 30 min')
    expect(mail.text).to.include(
      `https://app.example.com/?from=2026-11-01&to=2026-11-30&projects=${project.id}`,
    )

    await this.sender.run(at('2026-12-10T05:00:00Z'))
    expect(this.outbox.sent).to.have.length(1)
    expect(await this.records(owner)).to.deep.equal(['monthly 2026-11-01 sent'])
  }

  /** "Coinciding kinds": the record's Monday 1 February 2027. */
  @test()
  @timeout(10000)
  async kindsThatFallOnTheSameMorningStaySeparateEmails() {
    // All three ticked on Sunday 31 January at 9:00 in Tokyo.
    const { owner, project } = await this.owner(
      '2027-01-31T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['daily', 'weekly', 'monthly'],
    )

    // Noon on that Sunday.
    await this.track(project, owner, '2027-01-31T03:00:00Z')

    expect(await this.sender.run(at('2027-01-31T23:00:00Z'))).to.deep.equal({
      sent: 3,
      nothing: 0,
      missed: 0,
      failed: 0,
    })
    expect(this.outbox.sent.map((mail) => mail.subject).sort()).to.deep.equal([
      'Daily summary: Sunday, January 31',
      'Monthly summary: January 2027',
      'Weekly summary: January 25 to 31',
    ])
    // Each is a summary of its own to the mail service too.
    expect(
      new Set(
        this.outbox.sent.map(
          (mail) =>
            /Resend-Idempotency-Key: (\S+)/i.exec(
              mail.raw.split(/\n[ \t]+/).join(' '),
            )?.[1],
        ),
      ).size,
    ).to.equal(3)
    expect(
      this.outbox.sent.every((mail) =>
        mail.raw
          .split(/\n[ \t]+/)
          .join(' ')
          .includes('Resend-Idempotency-Key: summary-'),
      ),
    ).to.equal(true)
    expect(await this.records(owner)).to.deep.equal([
      'monthly 2027-01-01 sent',
      'weekly 2027-01-25 sent',
      'daily 2027-01-31 sent',
    ])
  }

  /** "Late": a weekly or a monthly is retried for three days. */
  @test()
  @timeout(10000)
  async aWeeklyThatCannotGoOutIsTriedForThreeDaysAndThenMissed() {
    const { owner, project } = await this.owner(
      '2026-11-09T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['weekly'],
    )

    await this.track(project, owner, '2026-11-10T03:00:00Z')

    // Due at 8:00 on Monday the 16th in Tokyo; the mail server is down
    // then, and on each run up to ten minutes before 8:00 on Thursday.
    for (const run of [
      '2026-11-15T23:00:00Z',
      '2026-11-17T23:00:00Z',
      '2026-11-18T22:50:00Z',
    ]) {
      this.mailDown()
      expect(await this.sender.run(at(run))).to.include({ failed: 1 })
    }
    expect(await this.records(owner)).to.deep.equal([])

    // On Thursday at 8:00 its three days are over.
    expect(await this.sender.run(at('2026-11-18T23:00:00Z'))).to.include({
      sent: 0,
      missed: 1,
    })
    expect(this.outbox.sent).to.have.length(0)
    expect(await this.records(owner)).to.deep.equal([
      'weekly 2026-11-09 missed',
    ])
    expect((await this.summaries.state(owner)).kinds[1]).to.deep.include({
      kind: 'weekly',
      ticked: true,
      latest: {
        firstDay: '2026-11-09',
        lastDay: '2026-11-15',
        outcome: 'missed',
      },
    })
  }

  @test()
  @timeout(10000)
  async aMonthlyStillGoesTwoDaysLate() {
    const { owner, project } = await this.owner(
      '2026-11-05T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['monthly'],
    )

    await this.track(project, owner, '2026-11-10T03:00:00Z')

    // The server's first run is at 8:00 on 3 December in Tokyo.
    expect(await this.sender.run(at('2026-12-02T23:00:00Z'))).to.include({
      sent: 1,
    })
    expect(this.outbox.sent[0].subject).to.equal(
      'Monthly summary: November 2026',
    )
  }

  /** "Plans": the monthly needs a plan that keeps a month. */
  @test()
  @timeout(10000)
  async aMonthlyOnTheFreePlanIsNotSentAndAnUpgradeResumesIt() {
    // A hosted server, where accounts have plans.
    this.config.entitlementSecret = 'a-billing-secret'

    const { owner, project } = await this.owner(null)
    const plan = (premium: boolean) =>
      this.conn.getRepository(User).update(owner.id, { premium })

    // Ticked while on Premium, then the plan ended.
    await plan(true)
    owner.premium = true
    await this.summaries.save(
      owner,
      { kinds: ['monthly'], timeZone: 'Asia/Tokyo', language: 'en' },
      at('2026-11-05T00:00:00Z'),
    )
    await plan(false)
    await this.track(project, owner, '2026-11-10T03:00:00Z')

    // Due on 1 December: nothing is sent, on that run or on a later one.
    expect(await this.sender.run(at('2026-11-30T23:00:00Z'))).to.deep.equal({
      sent: 0,
      nothing: 0,
      missed: 0,
      failed: 0,
    })
    expect(this.outbox.sent).to.have.length(0)
    expect(await this.records(owner)).to.deep.equal(['monthly 2026-11-01 held'])

    // The tick stays.
    owner.premium = false

    const [, , monthly] = (await this.summaries.state(owner)).kinds

    expect(monthly).to.deep.include({
      kind: 'monthly',
      ticked: true,
      blockedBy: 'needs-premium',
    })

    // An upgrade the next day does not bring November's back: the plan is
    // the one the owner had when it was due.
    await plan(true)
    await this.sender.run(at('2026-12-01T23:00:00Z'))
    expect(this.outbox.sent).to.have.length(0)

    // December's goes on 1 January, with no visit to Settings.
    await this.track(project, owner, '2026-12-10T03:00:00Z')
    expect(await this.sender.run(at('2026-12-31T23:00:00Z'))).to.include({
      sent: 1,
    })
    expect(this.outbox.sent[0].subject).to.equal(
      'Monthly summary: December 2026',
    )
  }

  /** "Unsubscribe": the link and the two headers every summary carries. */
  @test()
  @timeout(10000)
  async everySummaryCarriesTheLinkAndTheHeadersThatStopItsKind() {
    const { owner, project } = await this.owner(
      '2026-11-09T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['daily', 'weekly'],
    )

    await this.track(project, owner, '2026-11-10T03:00:00Z')
    await this.sender.run(at('2026-11-10T23:00:00Z'))

    const [mail] = this.outbox.sent
    // A long header is folded onto a second line on its way out.
    const raw = mail.raw.split(/\r?\n[ \t]+/).join(' ')
    const link = /https:\/\/app\.example\.com\/unsubscribe#([\w-]+)/.exec(
      mail.text,
    )
    const header = /^List-Unsubscribe: <(\S+)>\r?$/im.exec(raw)

    expect(mail.subject).to.equal('Daily summary: Tuesday, November 10')
    expect(link, 'the link in the text').to.not.equal(null)
    expect(header, 'the header').to.not.equal(null)

    const token = link![1]

    expect(mail.text).to.include(
      [
        'Stop the daily summary',
        `https://app.example.com/unsubscribe#${token}`,
      ].join('\n'),
    )
    expect(mail.html).to.include(
      `href="https://app.example.com/unsubscribe#${token}"`,
    )
    expect(header![1]).to.equal(
      `https://app.example.com/api/summary-emails/unsubscribe/${token}`,
    )
    expect(raw).to.match(
      /^List-Unsubscribe-Post: List-Unsubscribe=One-Click\r?$/im,
    )

    // Followed, it stops the daily and leaves the weekly.
    expect(await this.summaries.unsubscribe(token)).to.deep.equal({
      kind: 'daily',
    })
    await this.track(project, owner, '2026-11-11T03:00:00Z')
    this.outbox.clear()
    await this.sender.run(at('2026-11-11T23:00:00Z'))
    expect(this.outbox.sent).to.have.length(0)

    // Monday the 16th: the weekly still comes, with a link of its own.
    await this.sender.run(at('2026-11-15T23:00:00Z'))
    expect(this.outbox.sent.map((sent) => sent.subject)).to.deep.equal([
      'Weekly summary: November 9 to 15',
    ])
    expect(this.outbox.sent[0].text).to.include('Stop the weekly summary')
    expect(this.outbox.sent[0].text).to.not.include(token)
  }

  /** "Address": a wallet account's profile email, once it is confirmed. */
  @test()
  @timeout(10000)
  async aWalletAccountsSummaryGoesToItsConfirmedProfileEmail() {
    const created = await this.userFixture.createUser()

    created.email = 'Ana@Example.com'

    const wallet = await runPromise(
      this.container.get<UserManager>('UserManager').saveSingle(created),
    )
    const project = await this.projects.createPersonal(wallet, 60)
    const settings = (confirmedEmail?: string) =>
      this.settings(wallet, {
        since: { daily: '2026-11-09T12:00:00.000Z' },
        timeZone: 'Asia/Tokyo',
        language: 'en',
        ...(confirmedEmail ? { confirmedEmail } : {}),
      })

    await this.track(project, wallet, '2026-11-10T03:00:00Z')
    await this.track(project, wallet, '2026-11-11T03:00:00Z')

    // Confirmed is the address the profile holds now, whatever its case.
    await settings('ana@example.com')
    expect(await this.sender.run(at('2026-11-10T23:00:00Z'))).to.include({
      sent: 1,
    })
    expect(this.outbox.sent.map((mail) => mail.to)).to.deep.equal([
      'Ana@Example.com',
    ])

    // Another address was confirmed, not this one: nothing goes.
    await settings('someone-else@example.com')
    this.outbox.clear()
    expect(await this.sender.run(at('2026-11-11T23:00:00Z'))).to.deep.equal({
      sent: 0,
      nothing: 0,
      missed: 0,
      failed: 0,
    })
    expect(this.outbox.sent).to.have.length(0)
  }

  /**
   * Late in a kind's time, the summary before the latest one lies further
   * back than the latest: three weeks for a weekly, three months for a
   * monthly. What was sent then is still on record, and is not missed.
   */
  @test()
  @timeout(10000)
  async lateInAWeekNothingIsMissedOfWeeksThatWereSent() {
    // Pago Pago is eleven hours behind UTC all year: 8:00 there is 19:00 UTC.
    const { owner, project } = await this.owner(
      // Ticked after 8:00 there on Monday 2 November: the first weekly
      // owed is the one for the week that starts that day.
      '2026-11-03T00:00:00Z',
      'Pacific/Pago_Pago',
      'en',
      ['weekly'],
    )

    // Noon there on Wednesday 4 November and Wednesday the 11th.
    await this.track(project, owner, '2026-11-04T23:00:00Z')
    await this.track(project, owner, '2026-11-11T23:00:00Z')

    expect(await this.sender.run(at('2026-11-09T19:00:00Z'))).to.include({
      sent: 1,
    })
    expect(await this.sender.run(at('2026-11-16T19:00:00Z'))).to.include({
      sent: 1,
    })

    const sent = ['weekly 2026-11-02 sent', 'weekly 2026-11-09 sent']

    expect(await this.records(owner)).to.deep.equal(sent)

    // Every evening of that week, through Sunday the 22nd at 20:00 there,
    // which is Monday morning in UTC: nothing to do, and nothing to say.
    for (const run of [
      '2026-11-19T07:00:00Z',
      '2026-11-22T07:00:00Z',
      '2026-11-23T07:00:00Z',
      '2026-11-23T18:59:00Z',
    ]) {
      expect(await this.sender.run(at(run)), run).to.deep.equal({
        sent: 0,
        nothing: 0,
        missed: 0,
        failed: 0,
      })
    }
    expect(this.outbox.sent).to.have.length(2)
    expect(await this.records(owner)).to.deep.equal(sent)
  }

  @test()
  @timeout(10000)
  async lateInAMonthNothingIsMissedOfMonthsThatWereSent() {
    const { owner, project } = await this.owner(
      // Ticked in October: the first monthly owed is October's.
      '2026-10-05T00:00:00Z',
      'Asia/Tokyo',
      'en',
      ['monthly'],
    )

    await this.track(project, owner, '2026-10-10T03:00:00Z')
    await this.track(project, owner, '2026-11-10T03:00:00Z')

    // 8:00 in Tokyo on 1 November and on 1 December.
    expect(await this.sender.run(at('2026-10-31T23:00:00Z'))).to.include({
      sent: 1,
    })
    expect(await this.sender.run(at('2026-11-30T23:00:00Z'))).to.include({
      sent: 1,
    })

    const sent = ['monthly 2026-10-01 sent', 'monthly 2026-11-01 sent']

    expect(await this.records(owner)).to.deep.equal(sent)

    // The 10th, the 25th and the last evening of December: October is
    // three months back by then, and was sent.
    for (const run of [
      '2026-12-10T03:00:00Z',
      '2026-12-25T03:00:00Z',
      '2026-12-31T22:59:00Z',
    ]) {
      expect(await this.sender.run(at(run)), run).to.deep.equal({
        sent: 0,
        nothing: 0,
        missed: 0,
        failed: 0,
      })
    }
    expect(this.outbox.sent).to.have.length(2)
    expect(await this.records(owner)).to.deep.equal(sent)
  }

  @test()
  @timeout(10000)
  async lateInADayNothingIsMissedOfDaysThatWereSent() {
    const { owner, project } = await this.owner(
      // Ticked after 8:00 there on the 9th: the first daily owed is the
      // 9th's own.
      '2026-11-09T20:00:00Z',
      'Pacific/Pago_Pago',
    )

    // Noon there on the 9th and the 10th.
    await this.track(project, owner, '2026-11-09T23:00:00Z')
    await this.track(project, owner, '2026-11-10T23:00:00Z')

    await this.sender.run(at('2026-11-10T19:00:00Z'))
    await this.sender.run(at('2026-11-11T19:00:00Z'))

    const sent = ['daily 2026-11-09 sent', 'daily 2026-11-10 sent']

    expect(await this.records(owner)).to.deep.equal(sent)
    // A minute before the next is due.
    expect(await this.sender.run(at('2026-11-12T18:59:00Z'))).to.deep.equal({
      sent: 0,
      nothing: 0,
      missed: 0,
      failed: 0,
    })
    expect(await this.records(owner)).to.deep.equal(sent)
  }
}
