import { suite, test, timeout } from '@testdeck/mocha'
import { expect } from 'chai'
import { randomUUID } from 'crypto'

import { Project } from '@/entity/project'
import { SummaryEmailRecord } from '@/entity/summary-email-record'
import { TimeAgent } from '@/entity/time-agent'
import { User } from '@/entity/user'
import { IConfigParameters, IMailSettings } from '@/model/config'
import { SummaryLanguage } from '@/model/summary-email'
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

  /** A Google account that owns a project, with the daily ticked at a moment. */
  private async owner(
    tickedAt: string | null,
    timeZone = 'Asia/Tokyo',
    language: SummaryLanguage = 'en',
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
        { kinds: ['daily'], timeZone, language },
        at(tickedAt),
      )
    }

    return { owner, project }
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
        'Email settings',
        'https://app.example.com/settings?tab=emails',
      ].join('\n'),
    )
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

    // A wallet account cannot tick one yet; were a tick there all the same,
    // nothing would go to an address nobody has confirmed.
    const walletProject = await this.projects.createPersonal(wallet, 60)

    await this.conn.getRepository(User).update(wallet.id, {
      summaryEmails: {
        since: { daily: '2026-11-09T12:00:00.000Z' },
        timeZone: 'Asia/Tokyo',
        language: 'en',
      },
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
    await this.sender.run(at('2026-11-10T23:10:00Z'))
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
      lastSentAt: null,
      latest: null,
    })

    await this.sender.run(at('2026-11-10T23:05:00Z'))
    expect(await daily()).to.deep.equal({
      kind: 'daily',
      ticked: true,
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
      lastSentAt: '2026-11-10T23:05:00.000Z',
      latest: {
        firstDay: '2026-11-11',
        lastDay: '2026-11-11',
        outcome: 'nothing',
      },
    })
  }
}
