import { inject, injectable } from 'inversify'
import { BadRequestError, NotFoundError } from 'routing-controllers'

import { User } from '@/entity/user'
import SummaryEmailUnavailableException from '@/exception/summary-email-unavailable-exception'
import SummaryTestLimitedException from '@/exception/summary-test-limited-exception'
import { IConfigParameters } from '@/model/config'
import { SummarySettingsDto, SummaryTestDto } from '@/model/dto/summary-email'
import {
  ISummaryEmailState,
  SUMMARY_KINDS,
  SummaryKind,
  SummaryKindBlock,
} from '@/model/summary-email'
import { ProjectRepository } from '@/repository/project-repository'
import { SummaryEmailRecordRepository } from '@/repository/summary-email-record-repository'
import { UserRepository } from '@/repository/user-repository'
import { AccountAddress } from '@/service/account-address'
import { runPromise } from '@/service/effect-bridge'
import { Mailer } from '@/service/mailer'
import { Plan } from '@/service/plan'
import { SummaryEmail } from '@/service/summary-email'
import { SummaryFigures } from '@/service/summary-figures'
import { SummaryLinks } from '@/service/summary-links'
import { SummaryPeriod } from '@/service/summary-period'
import { SummarySchedule } from '@/service/summary-schedule'
import { SummaryTestLimit } from '@/service/summary-test-limit'

/** How many test emails an account may send in any 24 hours. */
const TESTS_A_DAY = 5
const DAY_MS = 86_400_000

/**
 * Summary emails (docs/summary-emails.md): an owner's tracked time on the
 * projects they own, sent to them by email. `SummaryFigures` reads the
 * figures, `SummaryEmail` words them and `Mailer` sends them; who may get
 * one, and when, is decided here.
 */
@injectable()
export class SummaryEmailManager {
  @inject('Mailer') protected mailer: Mailer
  @inject('Plan') protected plan: Plan
  @inject('ProjectRepository') protected projects: ProjectRepository
  @inject('SummaryEmailRecordRepository')
  protected records: SummaryEmailRecordRepository
  @inject('UserRepository') protected users: UserRepository
  @inject('SummaryFigures') protected figures: SummaryFigures
  @inject('SummaryLinks') protected links: SummaryLinks
  @inject('SummaryTestLimit') protected limit: SummaryTestLimit
  @inject('parameters') protected parameters: IConfigParameters

  /**
   * Where an account's summaries go, and what stands in the way of sending
   * one. The address is proven: a Google account's is its sign-in email,
   * which Google verified; a wallet account's is its profile email, which
   * nothing confirms yet, so for now it gets no summary.
   */
  public async state(user: User): Promise<ISummaryEmailState> {
    const settings = user.summaryEmails ?? {}

    return {
      ...(await this.recipient(user)),
      timeZone: settings.timeZone ?? null,
      kinds: await Promise.all(
        SUMMARY_KINDS.map(async (kind) => {
          const [latest, lastSent] = await Promise.all([
            this.records.latest(user.id, kind),
            this.records.lastSent(user.id, kind),
          ])

          return {
            kind,
            ticked: Boolean(settings.since?.[kind]),
            blockedBy: this.kindBlock(user, kind),
            lastSentAt: lastSent?.sentAt?.toISOString() ?? null,
            latest: latest && {
              firstDay: latest.firstDay,
              lastDay: latest.lastDay,
              outcome: latest.outcome,
            },
          }
        }),
      ),
    }
  }

  /**
   * Saves the tab: which kinds are ticked, the time zone, and the language
   * the dashboard was showing, which summaries are then written in. A kind
   * is ticked only where a summary can be sent, on a plan that keeps its
   * period, so a tick always means mail will come; one that is already
   * ticked stays, with the moment it was ticked, whatever has changed since.
   */
  public async save(
    user: User,
    settings: SummarySettingsDto,
    now = new Date(),
  ): Promise<ISummaryEmailState> {
    if (!SummaryPeriod.isTimeZone(settings.timeZone)) {
      throw new BadRequestError('Invalid timezone')
    }

    const before = user.summaryEmails?.since ?? {}
    const added = settings.kinds.filter((kind) => !before[kind])
    const { blockedBy } = await this.recipient(user)

    if (added.length && blockedBy) {
      throw new SummaryEmailUnavailableException(blockedBy)
    }

    const kindBlock = added
      .map((kind) => this.kindBlock(user, kind))
      .find((block) => block !== null)

    if (kindBlock) throw new SummaryEmailUnavailableException(kindBlock)

    user.summaryEmails = {
      ...user.summaryEmails,
      since: Object.fromEntries(
        settings.kinds.map((kind) => [kind, before[kind] ?? now.toISOString()]),
      ),
      timeZone: settings.timeZone,
      language: settings.language,
    }
    await this.users
      .getRepo()
      .update(user.id, { summaryEmails: user.summaryEmails })

    return this.state(user)
  }

  /**
   * Switches one kind off for the account a summary's link names
   * ("Unsubscribe"). The link is all it takes: no session is read. It can
   * only switch off, so a forwarded email can do no more than that, and
   * following it twice changes nothing more. 404 for anything that is not
   * such a link, and for an account that is gone.
   */
  public async unsubscribe(token: string): Promise<{ kind: SummaryKind }> {
    const link = this.links.readUnsubscribe(token)
    const user = link
      ? await this.users.getRepo().findOneBy({ id: link.userId })
      : null

    if (!link || !user) throw new NotFoundError('This link is not known')

    const since = { ...user.summaryEmails?.since }

    if (since[link.kind]) {
      delete since[link.kind]
      await this.users
        .getRepo()
        .update(user.id, { summaryEmails: { ...user.summaryEmails, since } })
    }

    return { kind: link.kind }
  }

  /**
   * What stands in the way of one kind alone ("Plans"): the monthly needs a
   * plan that keeps a month. A monthly ticked before the plan ended stays
   * ticked, and is not sent until the plan is back.
   */
  private kindBlock(user: User, kind: SummaryKind): SummaryKindBlock | null {
    return SummarySchedule.spansMonth(kind) && !this.plan.keepsMonth(user)
      ? 'needs-premium'
      : null
  }

  /** Where the account's summaries go, and what stands in the way of one. */
  private async recipient(
    user: User,
  ): Promise<Pick<ISummaryEmailState, 'email' | 'blockedBy'>> {
    const email = user.contactEmail

    if (!this.mailer.isSetUp()) return { email, blockedBy: 'mail-not-set-up' }

    const owned = await runPromise(this.projects.findOwnedIds(user))

    if (!owned.length) return { email, blockedBy: 'no-project' }
    if (!email) return { email, blockedBy: 'no-email' }
    if (!AccountAddress.isEmail(user.address ?? '')) {
      return { email, blockedBy: 'email-not-confirmed' }
    }

    return { email, blockedBy: null }
  }

  /**
   * Sends yesterday's daily summary to the account at once, even when the
   * day is empty: the one case where an empty summary is sent. It shows an
   * owner what a summary is, and whoever runs the server that its mail
   * settings work.
   */
  public async sendTest(
    user: User,
    request: SummaryTestDto,
    now = new Date(),
  ): Promise<void> {
    if (!SummaryPeriod.isTimeZone(request.timeZone)) {
      throw new BadRequestError('Invalid timezone')
    }

    const { email, blockedBy } = await this.recipient(user)

    if (blockedBy || !email) {
      throw new SummaryEmailUnavailableException(blockedBy ?? 'no-email')
    }

    // Five in any 24 hours, counted with the account so a restart does not
    // start the count again: a mail service allows only so many emails a
    // day, and one account must not use up every owner's.
    const dayAgo = now.getTime() - DAY_MS
    const tests = (user.summaryEmails?.tests ?? []).filter(
      (sentAt) => Date.parse(sentAt) > dayAgo,
    )

    if (tests.length >= TESTS_A_DAY) {
      throw new SummaryTestLimitedException(
        'daily-cap',
        Math.ceil((Date.parse(tests[0]) - dayAgo) / 1000),
      )
    }

    // After the refusals above, so a press that could send nothing is not
    // the account's one try for the minute.
    this.limit.take(user.id, now.getTime())

    const period = SummaryPeriod.yesterday(now, request.timeZone)
    const figures = await this.figures.read(user, period)

    await this.mailer.send({
      kind: 'summary-test',
      to: email,
      ...SummaryEmail.of({
        kind: 'daily',
        figures,
        period,
        language: request.language,
        readAt: now,
        publicUrl: this.parameters.mail?.publicUrl ?? '',
        sentBecause: 'test',
      }),
    })

    // Only an email the mail server accepted counts towards the five, so
    // whoever is still setting the server up can keep trying.
    user.summaryEmails = {
      ...user.summaryEmails,
      tests: [...tests, now.toISOString()],
    }
    await this.users
      .getRepo()
      .update(user.id, { summaryEmails: user.summaryEmails })
  }
}
