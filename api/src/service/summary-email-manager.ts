import { inject, injectable } from 'inversify'
import { BadRequestError, HttpError, NotFoundError } from 'routing-controllers'

import { User } from '@/entity/user'
import SummaryConfirmLimitedException from '@/exception/summary-confirm-limited-exception'
import SummaryEmailUnavailableException from '@/exception/summary-email-unavailable-exception'
import SummaryTestLimitedException from '@/exception/summary-test-limited-exception'
import { IConfigParameters } from '@/model/config'
import {
  SummaryConfirmationDto,
  SummarySettingsDto,
  SummaryTestDto,
} from '@/model/dto/summary-email'
import {
  ISummaryEmailState,
  ISummarySettings,
  SUMMARY_KINDS,
  SummaryKind,
  SummaryKindBlock,
} from '@/model/summary-email'
import { ProjectRepository } from '@/repository/project-repository'
import { SummaryEmailRecordRepository } from '@/repository/summary-email-record-repository'
import { UserRepository } from '@/repository/user-repository'
import { runPromise } from '@/service/effect-bridge'
import { Mailer } from '@/service/mailer'
import { Plan } from '@/service/plan'
import { SummaryConfirmEmail } from '@/service/summary-confirm-email'
import { SummaryConfirmLimit } from '@/service/summary-confirm-limit'
import { SummaryEmail } from '@/service/summary-email'
import { SummaryFigures } from '@/service/summary-figures'
import { SummaryLinks } from '@/service/summary-links'
import { SummaryMailBudget } from '@/service/summary-mail-budget'
import { SummaryPeriod } from '@/service/summary-period'
import { SummaryRecipient } from '@/service/summary-recipient'
import { SummarySchedule } from '@/service/summary-schedule'
import { SummaryTestLimit } from '@/service/summary-test-limit'

/**
 * How many test emails an account may send in any 24 hours, and how many
 * confirmation links.
 */
const SENDS_A_DAY = 5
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
  @inject('SummaryMailBudget') protected budget: SummaryMailBudget
  @inject('SummaryTestLimit') protected limit: SummaryTestLimit
  @inject('SummaryConfirmLimit') protected confirmLimit: SummaryConfirmLimit
  @inject('parameters') protected parameters: IConfigParameters

  /**
   * Where an account's summaries go, and what stands in the way of sending
   * one. The address is proven: a Google account's is its sign-in email,
   * which Google verified; a wallet account's is its profile email, once
   * its holder has confirmed it through a link sent to it.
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

    const { blockedBy } = await this.recipient(user)

    await this.change(user, (stored) => {
      // Which ticks are new is told from the row as it is now: one that a
      // link has switched off meanwhile is a new tick again.
      const before = stored.since ?? {}
      const added = settings.kinds.filter((kind) => !before[kind])
      const refused =
        added.length > 0
          ? (blockedBy ??
            added
              .map((kind) => this.kindBlock(user, kind))
              .find((block) => block !== null))
          : null

      if (refused) throw new SummaryEmailUnavailableException(refused)

      return {
        ...stored,
        since: Object.fromEntries(
          settings.kinds.map((kind) => [
            kind,
            before[kind] ?? now.toISOString(),
          ]),
        ),
        timeZone: settings.timeZone,
        language: settings.language,
      }
    })

    return this.state(user)
  }

  /**
   * Changes what the account chose, on the row as it is now
   * (`UserRepository.changeSummaryEmails`), and brings the copy this
   * request holds up to date with it.
   */
  private async change(
    user: User,
    change: (
      stored: ISummarySettings,
      account: User,
    ) => ISummarySettings | null,
  ): Promise<void> {
    const account = await this.users.changeSummaryEmails(user.id, change)

    if (account) user.summaryEmails = account.summaryEmails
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
    const account = link
      ? await this.users.changeSummaryEmails(link.userId, (stored) => {
          if (!stored.since?.[link.kind]) return null

          const since = { ...stored.since }

          delete since[link.kind]

          return { ...stored, since }
        })
      : null

    if (!link || !account) throw new NotFoundError('This link is not known')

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
  ): Promise<
    Pick<ISummaryEmailState, 'email' | 'emailConfirmed' | 'blockedBy'>
  > {
    const to = {
      email: user.contactEmail,
      emailConfirmed: SummaryRecipient.proven(user) !== null,
    }

    if (!this.mailer.isSetUp()) return { ...to, blockedBy: 'mail-not-set-up' }

    const owned = await runPromise(this.projects.findOwnedIds(user))

    if (!owned.length) return { ...to, blockedBy: 'no-project' }
    if (!to.email) return { ...to, blockedBy: 'no-email' }
    if (!to.emailConfirmed) return { ...to, blockedBy: 'email-not-confirmed' }

    return { ...to, blockedBy: null }
  }

  /**
   * Sends a wallet account the link that confirms its profile email
   * ("Confirming a wallet account's email"), in the language the dashboard
   * is showing. The link works once, for 24 hours, for the address it was
   * sent to, and a new one ends the one before. At most one a minute and
   * five in any 24 hours, so the button cannot flood a mailbox.
   */
  public async sendConfirmation(
    user: User,
    request: SummaryConfirmationDto,
    now = new Date(),
  ): Promise<void> {
    const mail = this.parameters.mail

    if (!mail || !this.mailer.isSetUp()) {
      throw new SummaryEmailUnavailableException('mail-not-set-up')
    }
    // A Google account's address needs no confirming, and one that is
    // confirmed needs none again.
    if (SummaryRecipient.proven(user)) {
      throw new HttpError(409, 'This address is already confirmed')
    }
    if (!user.email) throw new SummaryEmailUnavailableException('no-email')

    const to = user.email
    const { token, hash } = this.links.newConfirm(user.id)

    await this.spend(user, 'confirms', to, now, async () => {
      await this.mailer.send({
        kind: 'summary-confirm',
        to,
        ...SummaryConfirmEmail.of({
          language: request.language,
          account: user.address,
          url: SummaryLinks.confirmPage(mail.publicUrl, token),
        }),
      })
    })

    // Kept once the mail server has taken the email: the hash of the
    // link's secret, never the secret itself.
    await this.change(user, (stored) => ({
      ...stored,
      confirm: {
        hash,
        email: to.trim().toLowerCase(),
        expiresAt: new Date(now.getTime() + DAY_MS).toISOString(),
      },
    }))
  }

  /**
   * Sends one of the emails an account may ask for only so often: five in
   * any 24 hours, and one try a minute. The five are counted with the
   * account, on its row under a lock, so a restart does not start the
   * count again and two requests at once cannot both be the fifth. The
   * place is taken before the email is sent and given back when the mail
   * server did not accept it: only an accepted email counts, so whoever is
   * still setting the server up can keep trying.
   */
  private async spend(
    user: User,
    counted: 'tests' | 'confirms',
    to: string,
    now: Date,
    send: () => Promise<void>,
  ): Promise<void> {
    const stamp = now.toISOString()
    const dayAgo = now.getTime() - DAY_MS
    const limited = (
      reason: 'daily-cap' | 'address-cap' | 'server-cap',
      retryAfterSeconds: number,
    ): Error =>
      counted === 'tests' && reason !== 'address-cap'
        ? new SummaryTestLimitedException(reason, retryAfterSeconds)
        : new SummaryConfirmLimitedException(reason, retryAfterSeconds)

    await this.change(user, (stored) => {
      const recent = (stored[counted] ?? []).filter(
        (sentAt) => Date.parse(sentAt) > dayAgo,
      )

      if (recent.length >= SENDS_A_DAY) {
        throw limited(
          'daily-cap',
          Math.ceil((Date.parse(recent[0]) - dayAgo) / 1000),
        )
      }

      return { ...stored, [counted]: [...recent, stamp] }
    })

    let placeId: string | null = null

    try {
      // Accounts are free to make, so the mailbox and the server have
      // limits of their own.
      const taken = await this.budget.take(
        counted === 'tests' ? 'test' : 'confirm',
        to,
        now,
      )

      if ('refused' in taken) {
        throw limited(taken.refused, taken.retryAfterSeconds)
      }
      placeId = taken.id

      // After the refusals above, so a press that could send nothing is not
      // the account's one try for the minute.
      const minute = counted === 'tests' ? this.limit : this.confirmLimit

      minute.take(user.id, now.getTime())
      await send()
    } catch (error) {
      if (placeId) await this.budget.giveBack(placeId)
      await this.change(user, (stored) => {
        const kept = [...(stored[counted] ?? [])]
        const place = kept.indexOf(stamp)

        if (place === -1) return null
        kept.splice(place, 1)

        return { ...stored, [counted]: kept }
      })

      throw error
    }
  }

  /**
   * Confirms the profile email a confirmation link was sent to. The link
   * is all it takes: no session is read. It works once, for 24 hours, and
   * only while the profile still holds the address it was sent to; anything
   * else is answered alike, with 404. Kinds that were ticked while the
   * address was unproven start with the next summary due.
   */
  public async confirm(token: string, now = new Date()): Promise<void> {
    const link = this.links.readConfirm(token)
    let confirmed = false

    if (link) {
      // Read and used under the row's lock: a link pressed twice at once
      // works once.
      await this.users.changeSummaryEmails(link.userId, (stored, account) => {
        const sent = stored.confirm
        const expiresAt = Date.parse(sent?.expiresAt ?? '')

        if (
          !sent ||
          !SummaryLinks.sameHash(sent.hash, link.hash) ||
          Number.isNaN(expiresAt) ||
          now.getTime() >= expiresAt ||
          !account.email ||
          !SummaryRecipient.same(account.email, sent.email)
        ) {
          return null
        }

        const settings = { ...stored }

        delete settings.confirm
        confirmed = true

        return {
          ...settings,
          confirmedEmail: sent.email,
          since: Object.fromEntries(
            Object.keys(settings.since ?? {}).map((kind) => [
              kind,
              now.toISOString(),
            ]),
          ),
        }
      })
    }

    if (!confirmed) throw new NotFoundError('This link does not work')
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

    // Five in any 24 hours: a mail service allows only so many emails a
    // day, and one account must not use up every owner's.
    await this.spend(user, 'tests', email, now, async () => {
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
    })
  }
}
