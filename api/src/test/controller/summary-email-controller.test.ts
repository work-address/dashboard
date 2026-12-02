import { suite, test, timeout } from '@testdeck/mocha'
import axios from 'axios'
import { expect } from 'chai'
import { randomUUID } from 'crypto'

import { getDataSource } from '@/connector/data-source'
import { Project } from '@/entity/project'
import { User } from '@/entity/user'
import { IMailSettings } from '@/model/config'
import { ILogger } from '@/model/logging'
import { SummaryKind } from '@/model/summary-email'
import { EProjectState } from '@/model/project'
import { runPromise } from '@/service/effect-bridge'
import { SummaryEmailManager } from '@/service/summary-email-manager'
import { SummaryLinks } from '@/service/summary-links'
import { SummaryTestLimit } from '@/service/summary-test-limit'
import { UserManager } from '@/service/user-manager'
import { BaseControllerTest } from '@/test/controller/base-controller.test'
import { MailOutbox } from '@/test/fixture/mail-outbox'

const DAY = 86400000
const HOUR = 3600000

/** `YYYY-MM-DD` of the day before now, on a clock this far ahead of UTC. */
const yesterday = (hoursAhead = 0) =>
  new Date(Date.now() + hoursAhead * HOUR - DAY).toISOString().slice(0, 10)

/** The three checkboxes, in the order the tab shows them. */
const KINDS = ['daily', 'weekly', 'monthly'] as const
/** A kind nobody has ticked and nothing was ever sent of. */
const UNTICKED = {
  ticked: false,
  blockedBy: null,
  lastSentAt: null,
  latest: null,
}

/**
 * Summary emails over HTTP (docs/summary-emails.md, "The dashboard"): what
 * the Settings tab is told, and the test email its button sends.
 */
@suite()
export class SummaryEmailControllerTest extends BaseControllerTest {
  private outbox: MailOutbox
  private savedMail: IMailSettings | null
  private savedSecret: string

  constructor() {
    super()
    this.outbox = this.container.get('MailTransport')
    this.savedMail = this.parameters.mail
    this.savedSecret = this.parameters.entitlementSecret
  }

  async before() {
    await super.before()
    this.outbox.clear()
    // Self-hosted, where no plan limits anything; the tests of the plan
    // rule say where they are.
    this.parameters.entitlementSecret = ''
  }

  async after() {
    this.parameters.mail = this.savedMail
    this.parameters.entitlementSecret = this.savedSecret
    await super.after()
  }

  private client(user?: User, headers: Record<string, string> = {}) {
    return axios.create({
      baseURL: `${this.url}/api`,
      headers: {
        ...(user
          ? { Authorization: this.authenticator.getTokens(user).accessToken }
          : {}),
        ...headers,
      },
      validateStatus: () => true,
    })
  }

  /** A Google account: its address is an email Google has verified. */
  private async googleAccount(name = 'Olga Owner'): Promise<User> {
    const user = await this.userFixture.createGoogleUser()

    user.name = name

    return runPromise(
      this.container.get<UserManager>('UserManager').saveSingle(user),
    )
  }

  private async project(owner: User, title: string): Promise<Project> {
    const project = await this.projectFixture.createPersonal(owner, 60)

    project.title = title
    project.user = owner

    return getDataSource().getRepository(Project).save(project)
  }

  private sendTest(user: User, body: object = {}) {
    return this.client(user).post('/summary-emails/test', {
      timeZone: 'UTC',
      language: 'en',
      ...body,
    })
  }

  @test()
  @timeout(10000)
  async theButtonSendsYesterdaysDailyToTheOwnerAtOnce() {
    const owner = await this.googleAccount()
    const project = await this.project(owner, 'Website redesign')
    const noon = Date.parse(`${yesterday()}T12:00:00Z`)

    await this.timeFixture.create(
      project,
      new Date(noon),
      new Date(noon + HOUR),
      owner,
    )

    const sent = await this.sendTest(owner)

    expect(sent.status).to.equal(204)
    expect(this.outbox.sent).to.have.length(1)

    const [mail] = this.outbox.sent

    expect(mail.to).to.equal(owner.address)
    expect(mail.subject).to.match(/^Daily summary: \w+, \w+ \d+$/)
    expect(mail.raw).to.include('From: Work Address <summary@example.com>')
    expect(mail.raw).to.include('Reply-To: hi@example.com')
    expect(mail.text).to.include(
      [
        'People  1 hr',
        'Agents  0 min',
        '',
        'Website redesign  1 hr',
        '  Olga Owner  1 hr',
        '',
        'Open the Dashboard',
        `https://app.example.com/?from=${yesterday()}&to=${yesterday()}&projects=${project.id}`,
      ].join('\n'),
    )
    expect(mail.html).to.include('Website redesign')
    expect(mail.html).to.include(
      `href="https://app.example.com/?from=${yesterday()}&amp;to=${yesterday()}&amp;projects=${project.id}"`,
    )
  }

  /** A wallet account: its address is a wallet, and its profile email is unproven. */
  private async walletAccount(email: string | null): Promise<User> {
    const user = await this.userFixture.createUser()

    user.email = email

    return runPromise(
      this.container.get<UserManager>('UserManager').saveSingle(user),
    )
  }

  private async state(user: User) {
    const { status, data } = await this.client(user).get('/summary-emails')

    expect(status).to.equal(200)

    return data
  }

  @test()
  @timeout(10000)
  async theTabIsToldWhereSummariesGoAndWhatStandsInTheWay() {
    const owner = await this.googleAccount()
    const newcomer = await this.googleAccount()
    const withEmail = await this.walletAccount('ana@example.com')
    const withoutEmail = await this.walletAccount(null)
    const projects = getDataSource().getRepository(Project)
    const project = await this.project(owner, 'Website redesign')

    await this.project(withEmail, 'Mobile app')
    await this.project(withoutEmail, 'Docs')

    // A Google account's address is the email Google verified.
    expect(await this.state(owner)).to.include({
      email: owner.address,
      blockedBy: null,
    })
    // Summaries cover projects you own.
    expect(await this.state(newcomer)).to.include({
      email: newcomer.address,
      blockedBy: 'no-project',
    })
    // A wallet account's email is the profile's, once it is confirmed, which
    // nothing can do yet.
    expect(await this.state(withEmail)).to.include({
      email: 'ana@example.com',
      blockedBy: 'email-not-confirmed',
    })
    expect(await this.state(withoutEmail)).to.include({
      email: null,
      blockedBy: 'no-email',
    })

    // Someone on a project who does not own it owns none.
    await projects.update(project.id, { workerAddresses: [newcomer.address] })
    expect(await this.state(newcomer)).to.include({ blockedBy: 'no-project' })

    // An account whose projects are all closed still owns projects; one
    // whose project is deleted does not.
    await projects.update(project.id, { state: EProjectState.INACTIVE })
    expect(await this.state(owner)).to.include({ blockedBy: null })
    await projects.softDelete({ id: project.id })
    expect(await this.state(owner)).to.include({ blockedBy: 'no-project' })

    // A server with no mail set up sends nobody anything, whoever asks.
    this.parameters.mail = null
    for (const account of [owner, newcomer, withEmail, withoutEmail]) {
      expect(await this.state(account)).to.include({
        blockedBy: 'mail-not-set-up',
      })
    }

    expect((await this.client().get('/summary-emails')).status).to.equal(401)
  }

  @test()
  @timeout(10000)
  async noTestGoesWhereNoSummaryCould() {
    const newcomer = await this.googleAccount()
    const withEmail = await this.walletAccount('ana@example.com')
    const withoutEmail = await this.walletAccount(null)

    await this.project(withEmail, 'Mobile app')
    await this.project(withoutEmail, 'Docs')

    const refused = async (user: User) => {
      const { status, data } = await this.sendTest(user)

      expect(status).to.equal(409)
      expect(data.name).to.equal('SummaryEmailUnavailableException')

      return data.reason
    }

    expect(await refused(newcomer)).to.equal('no-project')
    expect(await refused(withEmail)).to.equal('email-not-confirmed')
    expect(await refused(withoutEmail)).to.equal('no-email')

    this.parameters.mail = null
    expect(await refused(newcomer)).to.equal('mail-not-set-up')
    this.parameters.mail = this.savedMail

    expect(this.outbox.sent).to.have.length(0)

    // A refusal is not the one test a minute: once a summary can go to the
    // account, the next press sends it.
    await this.project(newcomer, 'Website redesign')
    expect((await this.sendTest(newcomer)).status).to.equal(204)
    expect(this.outbox.sent).to.have.length(1)
    expect(this.outbox.sent[0].text).to.include(
      'No time was tracked on your projects that day.',
    )
  }

  @test()
  @timeout(10000)
  async theButtonSendsAtMostOneTestAMinute() {
    const owner = await this.googleAccount()
    const other = await this.googleAccount()

    await this.project(owner, 'Website redesign')
    await this.project(other, 'Mobile app')

    expect((await this.sendTest(owner)).status).to.equal(204)

    const again = await this.sendTest(owner)

    expect(again.status).to.equal(429)
    expect(again.data).to.include({
      name: 'SummaryTestLimitedException',
      reason: 'too-soon',
    })
    expect(Number(again.headers['retry-after'])).to.be.within(1, 60)
    // Each account has its own minute.
    expect((await this.sendTest(other)).status).to.equal(204)
    expect(this.outbox.sent.map((mail) => mail.to)).to.deep.equal([
      owner.address,
      other.address,
    ])
  }

  @test()
  @timeout(10000)
  async theTestIsInTheDashboardsLanguageOnTheOwnersCalendar() {
    const owner = await this.googleAccount()
    const project = await this.project(owner, 'Website redesign')
    // Kiritimati is fourteen hours ahead of UTC all year: half an hour ago
    // there is on its today, and a day before that on its yesterday.
    const recent = Date.now() - HOUR / 2

    await this.timeFixture.create(
      project,
      new Date(recent - DAY),
      new Date(recent - DAY + 10 * 60000),
      owner,
    )
    await this.timeFixture.create(
      project,
      new Date(recent),
      new Date(recent + 10 * 60000),
      owner,
    )

    const sent = await this.sendTest(owner, {
      timeZone: 'Pacific/Kiritimati',
      language: 'ru',
    })

    expect(sent.status).to.equal(204)

    const [mail] = this.outbox.sent

    expect(mail.subject).to.match(/^Ежедневная сводка: /)
    expect(mail.text).to.include('Люди  10 мин')
    expect(mail.text).to.include(
      `/?from=${yesterday(14)}&to=${yesterday(14)}&projects=${project.id}`,
    )
    expect(mail.text).to.include('по времени Pacific/Kiritimati.')
    expect(mail.html).to.include('<html lang="ru">')
  }

  @test()
  @timeout(10000)
  async aRequestThatCannotBeMeantIsRefused() {
    const owner = await this.googleAccount()

    await this.project(owner, 'Website redesign')

    for (const body of [
      { timeZone: 'Atlantis/Nowhere' },
      { timeZone: '' },
      { timeZone: 42 },
      { language: 'fr' },
      { language: null },
      { to: 'someone-else@example.com' },
    ]) {
      const { status } = await this.sendTest(owner, body)

      expect(status, JSON.stringify(body)).to.equal(400)
    }

    expect(
      (
        await this.client().post('/summary-emails/test', {
          timeZone: 'UTC',
          language: 'en',
        })
      ).status,
    ).to.equal(401)
    expect(this.outbox.sent).to.have.length(0)
    // None of them was the minute's one test.
    expect((await this.sendTest(owner)).status).to.equal(204)
  }

  @test()
  @timeout(10000)
  async aMailServerThatRefusesIsReportedToWhoeverPressed() {
    const owner = await this.googleAccount()

    await this.project(owner, 'Website redesign')
    this.outbox.refuseNext(
      Object.assign(new Error(`535 Invalid login for ${owner.address}`), {
        code: 'EAUTH',
        responseCode: 535,
        command: 'AUTH PLAIN',
      }),
    )

    const { status, data } = await this.sendTest(owner)

    expect(status).to.equal(502)
    expect(data).to.deep.equal({
      name: 'MailFailedException',
      message: 'The mail server did not accept the email',
      reason: 'EAUTH',
    })
    expect(this.outbox.sent).to.have.length(0)
  }

  private save(user: User, body: object = {}) {
    return this.client(user).put('/summary-emails', {
      kinds: ['daily'],
      timeZone: 'Europe/Lisbon',
      language: 'en',
      ...body,
    })
  }

  private async stored(user: User) {
    const { summaryEmails } = await getDataSource()
      .getRepository(User)
      .findOneByOrFail({ id: user.id })

    return summaryEmails
  }

  /** "At the start": every checkbox is unticked, and no time zone is kept. */
  @test()
  @timeout(10000)
  async nothingIsTickedUntilTheOwnerSavesTheTab() {
    const owner = await this.googleAccount()

    await this.project(owner, 'Website redesign')

    expect(await this.state(owner)).to.deep.equal({
      email: owner.address,
      blockedBy: null,
      timeZone: null,
      kinds: KINDS.map((kind) => ({ ...UNTICKED, kind })),
    })
    expect(await this.stored(owner)).to.deep.equal({})
  }

  @test()
  @timeout(10000)
  async theTabSavesItsTicksItsTimeZoneAndTheLanguageItWasIn() {
    const owner = await this.googleAccount()

    await this.project(owner, 'Website redesign')

    const before = Date.now()
    const saved = await this.save(owner, {
      timeZone: 'Asia/Tokyo',
      language: 'ja',
    })

    expect(saved.status).to.equal(200)
    expect(saved.data).to.deep.equal({
      email: owner.address,
      blockedBy: null,
      timeZone: 'Asia/Tokyo',
      kinds: KINDS.map((kind) => ({
        ...UNTICKED,
        kind,
        ticked: kind === 'daily',
      })),
    })
    expect(await this.state(owner)).to.deep.equal(saved.data)

    const first = await this.stored(owner)

    expect(first).to.include({ timeZone: 'Asia/Tokyo', language: 'ja' })
    // When it was ticked is kept: a summary due before then is not sent.
    expect(Date.parse(first.since!.daily!)).to.be.within(before, Date.now())

    // Saving again with the tick as it was keeps the moment it was ticked.
    await this.save(owner, { timeZone: 'Europe/Lisbon', language: 'ru' })

    const second = await this.stored(owner)

    expect(second).to.deep.equal({
      since: first.since,
      timeZone: 'Europe/Lisbon',
      language: 'ru',
    })

    // Unticked is unticked, and a later tick is a new one.
    const cleared = await this.save(owner, { kinds: [] })

    expect(cleared.data.kinds).to.deep.equal(
      KINDS.map((kind) => ({ ...UNTICKED, kind })),
    )
    expect((await this.stored(owner)).since).to.deep.equal({})

    await this.save(owner)
    expect(Date.parse((await this.stored(owner)).since!.daily!)).to.be.at.least(
      Date.parse(first.since!.daily!),
    )
  }

  /** A tick always means mail will come. */
  @test()
  @timeout(10000)
  async aSummaryIsTickedOnlyWhereOneCanBeSent() {
    const newcomer = await this.googleAccount()
    const withEmail = await this.walletAccount('ana@example.com')

    await this.project(withEmail, 'Mobile app')

    for (const [account, reason] of [
      [newcomer, 'no-project'],
      [withEmail, 'email-not-confirmed'],
    ] as const) {
      const refused = await this.save(account)

      expect(refused.status).to.equal(409)
      expect(refused.data.reason).to.equal(reason)
      expect(await this.stored(account)).to.deep.equal({})

      // The time zone can be kept all the same.
      const kept = await this.save(account, {
        kinds: [],
        timeZone: 'Asia/Tokyo',
      })

      expect(kept.status).to.equal(200)
      expect(kept.data).to.include({
        timeZone: 'Asia/Tokyo',
        blockedBy: reason,
      })
    }

    // A tick made while one could be sent stays when that changes: the
    // owner unticks it, nothing else does.
    const owner = await this.googleAccount()
    const project = await this.project(owner, 'Website redesign')

    await this.save(owner)
    await getDataSource().getRepository(Project).softDelete({ id: project.id })

    const resaved = await this.save(owner, { timeZone: 'Asia/Tokyo' })

    expect(resaved.status).to.equal(200)
    expect(resaved.data.kinds[0]).to.include({ kind: 'daily', ticked: true })
  }

  @test()
  @timeout(10000)
  async theTabSavesOnlyWhatItCanMean() {
    const owner = await this.googleAccount()

    await this.project(owner, 'Website redesign')

    for (const body of [
      { timeZone: 'Atlantis/Nowhere' },
      { timeZone: '+09:00' },
      { timeZone: '' },
      { language: 'fr' },
      { kinds: ['hourly'] },
      { kinds: ['daily', 'daily'] },
      { kinds: 'daily' },
      { kinds: undefined },
      { email: 'someone-else@example.com' },
    ]) {
      const { status } = await this.save(owner, body)

      expect(status, JSON.stringify(body)).to.equal(400)
    }

    expect(await this.stored(owner)).to.deep.equal({})
    expect(
      (
        await this.client().put('/summary-emails', {
          kinds: [],
          timeZone: 'UTC',
          language: 'en',
        })
      ).status,
    ).to.equal(401)
  }

  /** "An account may try once a minute, and may send five in any 24 hours." */
  @test()
  @timeout(10000)
  async anAccountSendsFiveTestEmailsInAnyTwentyFourHours() {
    const owner = await this.googleAccount()
    const summaries = this.container.get<SummaryEmailManager>(
      'SummaryEmailManager',
    )
    const request = { timeZone: 'UTC', language: 'en' as const }
    const started = Date.now()
    const minutes = (count: number) => new Date(started + count * 60_000)
    const fresh = () =>
      getDataSource().getRepository(User).findOneByOrFail({ id: owner.id })
    const refusal = async (now: Date) => {
      try {
        await summaries.sendTest(await fresh(), request, now)
      } catch (error) {
        return error as { httpCode: number; reason: string }
      }

      return undefined
    }

    await this.project(owner, 'Website redesign')

    // A mail server that refuses is not one of the five: whoever is still
    // setting the server up can keep trying.
    this.outbox.refuseNext(
      Object.assign(new Error('Invalid login'), { code: 'EAUTH' }),
    )
    expect(await refusal(minutes(0))).to.include({ httpCode: 502 })

    for (const minute of [1, 2, 3, 4, 5]) {
      expect(await refusal(minutes(minute)), `test ${minute}`).to.equal(
        undefined,
      )
    }
    expect(this.outbox.sent).to.have.length(5)

    // The sixth is refused, a minute on and hours on alike.
    for (const minute of [6, 60, 23 * 60]) {
      expect(await refusal(minutes(minute))).to.include({
        httpCode: 429,
        reason: 'daily-cap',
      })
    }
    expect(this.outbox.sent).to.have.length(5)

    // Over HTTP the tab is told which limit it met, and when to come back:
    // the first of the five went out a minute into the day.
    const capped = await this.sendTest(owner)

    expect(capped.status).to.equal(429)
    expect(capped.data).to.include({
      name: 'SummaryTestLimitedException',
      reason: 'daily-cap',
    })
    expect(Number(capped.headers['retry-after'])).to.be.within(
      23 * 3600,
      24 * 3600 + 60,
    )

    // The twenty-four hours roll: half a minute before the first of the
    // five is a day old there is still no room, and at that moment there is.
    const dayOn = minutes(24 * 60 + 1).getTime()

    expect(await refusal(new Date(dayOn - 30_000))).to.include({
      reason: 'daily-cap',
    })
    expect(await refusal(new Date(dayOn))).to.equal(undefined)
    expect(this.outbox.sent).to.have.length(6)

    // The count is the account's own, kept with it, and saving the tab
    // keeps it.
    await this.save(owner)
    expect((await this.stored(owner)).tests).to.have.length(5)
    expect(await refusal(new Date(dayOn + 30_000))).to.include({
      reason: 'daily-cap',
    })
  }

  @test()
  anAccountsMinuteComesBack() {
    const limit = new SummaryTestLimit()
    const sends = (account: string, at: number) => {
      try {
        limit.take(account, at)
      } catch (error) {
        return (error as { httpCode?: number }).httpCode
      }

      return 204
    }

    expect(sends('ana', 0)).to.equal(204)
    expect(sends('ana', 1)).to.equal(429)
    expect(limit.retryAfterSeconds('ana', 1)).to.equal(60)
    expect(sends('ana', 59_999)).to.equal(429)
    expect(limit.retryAfterSeconds('ana', 59_001)).to.equal(1)
    // A press that was refused does not start the minute again.
    expect(sends('ana', 60_000)).to.equal(204)
    expect(sends('ana', 60_001)).to.equal(429)
    expect(sends('ben', 60_001)).to.equal(204)
    expect(limit.retryAfterSeconds('nobody', 0)).to.equal(0)
  }

  /** "Plans": daily and weekly on every plan, monthly on one that keeps a month. */
  @test()
  @timeout(10000)
  async theMonthlyNeedsAPlanThatKeepsAMonth() {
    const owner = await this.googleAccount()
    const plan = (premium: boolean) =>
      getDataSource().getRepository(User).update(owner.id, { premium })
    const blocks = async () =>
      (await this.state(owner)).kinds.map(
        ({ kind, ticked, blockedBy }: Record<string, unknown>) =>
          [kind, ticked ? 'ticked' : 'unticked', blockedBy ?? 'free'].join(' '),
      )

    await this.project(owner, 'Website redesign')

    // A self-hosted server has no plans: every kind can be ticked.
    this.parameters.entitlementSecret = ''
    expect(await blocks()).to.deep.equal([
      'daily unticked free',
      'weekly unticked free',
      'monthly unticked free',
    ])

    // A hosted server, on the free plan.
    this.parameters.entitlementSecret = 'a-billing-secret'
    expect(await blocks()).to.deep.equal([
      'daily unticked free',
      'weekly unticked free',
      'monthly unticked needs-premium',
    ])

    const refused = await this.save(owner, {
      kinds: ['daily', 'weekly', 'monthly'],
    })

    expect(refused.status).to.equal(409)
    expect(refused.data).to.include({
      name: 'SummaryEmailUnavailableException',
      reason: 'needs-premium',
    })
    expect(await this.stored(owner)).to.deep.equal({})

    // Daily and weekly work on every plan.
    expect(
      (await this.save(owner, { kinds: ['daily', 'weekly'] })).status,
    ).to.equal(200)

    // On Premium the monthly can be ticked.
    await plan(true)
    expect(
      (await this.save(owner, { kinds: ['daily', 'weekly', 'monthly'] }))
        .status,
    ).to.equal(200)

    const ticked = (await this.stored(owner)).since

    // The tick survives a drop to Free: the tab can be saved with it,
    // and it keeps the moment it was ticked.
    await plan(false)
    expect(await blocks()).to.deep.equal([
      'daily ticked free',
      'weekly ticked free',
      'monthly ticked needs-premium',
    ])
    expect(
      (
        await this.save(owner, {
          kinds: ['daily', 'weekly', 'monthly'],
          timeZone: 'Europe/Lisbon',
        })
      ).status,
    ).to.equal(200)
    expect((await this.stored(owner)).since).to.deep.equal(ticked)

    // Unticked on Free, it cannot be ticked again there.
    await this.save(owner, { kinds: ['daily'] })
    expect(
      (await this.save(owner, { kinds: ['daily', 'monthly'] })).status,
    ).to.equal(409)
  }

  /** The secret of the link a summary of this kind carries for an account. */
  private unsubscribeToken(user: User, kind: SummaryKind = 'daily') {
    return this.container
      .get<SummaryLinks>('SummaryLinks')
      .unsubscribeToken(user.id, kind)
  }

  /** An owner with these kinds ticked. */
  private async subscriber(kinds: SummaryKind[] = ['daily', 'weekly']) {
    const owner = await this.googleAccount()

    await this.project(owner, 'Website redesign')
    expect((await this.save(owner, { kinds })).status).to.equal(200)

    return owner
  }

  private async ticks(user: User) {
    return (await this.state(user)).kinds
      .filter(({ ticked }: { ticked: boolean }) => ticked)
      .map(({ kind }: { kind: string }) => kind)
  }

  /** "Unsubscribe": one click, without signing in, for one kind. */
  @test()
  @timeout(10000)
  async aSummarysLinkSwitchesOffItsOneKindWithoutASignIn() {
    const owner = await this.subscriber()
    const other = await this.subscriber()
    const token = this.unsubscribeToken(owner)

    // Nobody is signed in: the page sends the link on as it is.
    const off = await this.client().post('/summary-emails/unsubscribe', {
      token,
    })

    expect(off.status).to.equal(200)
    expect(off.data).to.deep.equal({ kind: 'daily' })
    // That one kind, for that one account.
    expect(await this.ticks(owner)).to.deep.equal(['weekly'])
    expect(await this.ticks(other)).to.deep.equal(['daily', 'weekly'])

    // Followed again, as from a forwarded copy, it says the same and
    // changes nothing more; a stale or foreign session beside it is not
    // read, and is never answered with 401.
    const sessions: Record<string, string>[] = [
      {},
      { Authorization: 'Bearer not-a-session' },
    ]

    for (const headers of sessions) {
      const again = await this.client(undefined, headers).post(
        '/summary-emails/unsubscribe',
        { token },
      )

      expect(again.status).to.equal(200)
      expect(again.data).to.deep.equal({ kind: 'daily' })
    }
    expect(await this.ticks(owner)).to.deep.equal(['weekly'])

    // It can only switch off: the owner ticks it again on the tab.
    await this.save(owner, { kinds: ['daily', 'weekly'] })
    expect(await this.ticks(owner)).to.deep.equal(['daily', 'weekly'])
  }

  /** The `List-Unsubscribe` header's address, as a mail app posts to it. */
  @test()
  @timeout(10000)
  async aMailAppsOwnButtonSwitchesTheKindOffWithOnePost() {
    const owner = await this.subscriber()
    const token = this.unsubscribeToken(owner, 'weekly')
    const address = `/summary-emails/unsubscribe/${token}`

    // A scanner that fetches the address finds nothing and changes nothing.
    for (const method of ['get', 'head'] as const) {
      const fetched = await this.client().request({ method, url: address })

      expect(fetched.status, method).to.be.oneOf([404, 405])
    }
    expect(await this.ticks(owner)).to.deep.equal(['daily', 'weekly'])

    const off = await this.client().post(
      address,
      'List-Unsubscribe=One-Click',
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    )

    expect(off.status).to.equal(200)
    expect(off.data).to.deep.equal({ kind: 'weekly' })
    expect(await this.ticks(owner)).to.deep.equal(['daily'])

    // A mail app may send the same as a form with parts, or nothing.
    const daily = `/summary-emails/unsubscribe/${this.unsubscribeToken(owner)}`

    expect((await this.client().post(daily)).status).to.equal(200)
    expect(await this.ticks(owner)).to.deep.equal([])
  }

  @test()
  @timeout(10000)
  async onlyALinkThisServerWroteSwitchesAnythingOff() {
    const owner = await this.subscriber()
    const token = this.unsubscribeToken(owner)
    const follow = (body: unknown) =>
      this.client().post('/summary-emails/unsubscribe', body)

    for (const wrong of [
      // One letter off, another kind's letter, and no link at all.
      token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'),
      token.slice(0, 22) + 'w' + token.slice(23),
      'not-a-link',
      // A link for an account that is gone.
      this.container
        .get<SummaryLinks>('SummaryLinks')
        .unsubscribeToken(randomUUID(), 'daily'),
    ]) {
      const refused = await follow({ token: wrong })

      expect(refused.status, wrong).to.equal(404)
      expect(
        (await this.client().post(`/summary-emails/unsubscribe/${wrong}`))
          .status,
        wrong,
      ).to.equal(404)
    }

    for (const body of [{}, { token: 5 }, { token, kind: 'weekly' }]) {
      expect((await follow(body)).status, JSON.stringify(body)).to.equal(400)
    }

    expect(await this.ticks(owner)).to.deep.equal(['daily', 'weekly'])
  }

  @test()
  @timeout(10000)
  async aLinksSecretStaysOutOfTheRequestLog() {
    const owner = await this.subscriber()
    const daily = this.unsubscribeToken(owner)
    const weekly = this.unsubscribeToken(owner, 'weekly')
    const logger = this.container.get<ILogger>('ILogger')
    const { info, warn, error } = logger
    const logged: unknown[] = []
    const keep = (...entry: unknown[]) => {
      logged.push(entry)
    }

    logger.info = keep
    logger.warn = keep
    logger.error = keep

    try {
      await this.client().post('/summary-emails/unsubscribe', { token: daily })
      await this.client().post(
        `/summary-emails/unsubscribe/${weekly}?from=mail`,
      )
      // Refused ones too.
      await this.client().post('/summary-emails/unsubscribe', {
        token: `${daily}x`,
        more: daily,
      })
      await this.client().get(`/summary-emails/unsubscribe/${weekly}`)
      // The line is written once the response has gone out.
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      logger.info = info
      logger.warn = warn
      logger.error = error
    }

    const all = JSON.stringify(logged)

    expect(all).to.include(
      '/api/summary-emails/unsubscribe/[REDACTED]?from=mail',
    )
    expect(all).to.not.include(daily)
    expect(all).to.not.include(weekly)
    expect(all).to.not.include(owner.address)
  }

  @test()
  @timeout(20000)
  async oneAddressFollowsOnlySoManyLinksAtOnce() {
    const from = (address: string) =>
      this.client(undefined, { 'X-Forwarded-For': address }).post(
        '/summary-emails/unsubscribe',
        { token: 'not-a-link' },
      )
    const answers = await Promise.all(
      Array.from({ length: 80 }, () => from('203.0.113.88')),
    )
    const refused = answers.filter((answer) => answer.status === 429)

    expect(refused.length).to.be.greaterThan(0)
    expect(answers.filter((answer) => answer.status === 404)).to.have.length(
      80 - refused.length,
    )
    expect(refused[0].headers['retry-after']).to.equal('1')
    // Another address is not held back by it.
    expect((await from('203.0.113.89')).status).to.equal(404)
  }

  /** A test email is no subscription. */
  @test()
  @timeout(10000)
  async aTestEmailCarriesNoUnsubscribeLinkOrHeader() {
    const owner = await this.subscriber()

    expect((await this.sendTest(owner)).status).to.equal(204)

    const [mail] = this.outbox.sent

    expect(mail.raw.toLowerCase()).to.not.include('list-unsubscribe')
    expect(mail.raw).to.not.include('/unsubscribe')
    expect(mail.text).to.not.include('Stop the')
  }
}
