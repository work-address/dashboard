import { inject, injectable } from 'inversify'

import { getDataSource } from '@/connector/data-source'
import { User } from '@/entity/user'
import { IConfigParameters } from '@/model/config'
import { ILogger } from '@/model/logging'
import { SUMMARY_KINDS, SummaryKind } from '@/model/summary-email'
import { SummaryEmailRecordRepository } from '@/repository/summary-email-record-repository'
import { UserRepository } from '@/repository/user-repository'
import { ErrorFormatter } from '@/service/error-formatter'
import { Mailer } from '@/service/mailer'
import { Plan } from '@/service/plan'
import { SummaryEmail } from '@/service/summary-email'
import { SummaryFigures } from '@/service/summary-figures'
import { SummaryLinks } from '@/service/summary-links'
import { SummaryPeriod } from '@/service/summary-period'
import { SummaryRecipient } from '@/service/summary-recipient'
import { ISummaryDue, SummarySchedule } from '@/service/summary-schedule'

/** What one run did, by what became of each summary it handled. */
export interface ISummaryRun {
  sent: number
  /** Periods with nothing tracked, for which no email goes. */
  nothing: number
  /** Summaries whose day to be sent ran out. */
  missed: number
  /** Sends that did not go through, and are tried again on the next run. */
  failed: number
}

/** The lock that keeps two API processes from sending the same emails. */
const LOCK = `hashtext('summary-emails')`

const DAY_MS = 86_400_000

/**
 * How many days back a run looks for what is already recorded: no summary
 * in its time to be sent, or just out of it, started longer ago.
 */
const LOOK_BACK_DAYS: Record<SummaryKind, number> = {
  daily: 5,
  weekly: 20,
  monthly: 70,
}

/**
 * The timed job (docs/summary-emails.md, "The timed job"): each run sends
 * the summary emails that are due and records what became of each.
 *
 * A summary is due when it is past 8:00 in its owner's time zone on the
 * morning after its period, the kind was ticked before that moment, and
 * there is no record of it. One that cannot go out is tried again on every
 * run while it is in its time, a day for a daily and three for a weekly or
 * a monthly, and then recorded as missed. The record is written after the
 * email has left, so a crash in between sends it twice rather than never;
 * the email carries a key that lets the mail service drop the second.
 *
 * Kinds that fall on the same morning stay separate emails.
 */
@injectable()
export class SummarySender {
  @inject('ILogger') protected logger: ILogger
  @inject('Mailer') protected mailer: Mailer
  @inject('parameters') protected parameters: IConfigParameters
  @inject('Plan') protected plan: Plan
  @inject('SummaryEmailRecordRepository')
  protected records: SummaryEmailRecordRepository
  @inject('SummaryFigures') protected figures: SummaryFigures
  @inject('SummaryLinks') protected links: SummaryLinks
  @inject('UserRepository') protected users: UserRepository

  /**
   * Sends what is due at `now`. Nothing, where the server has no mail set
   * up; and null when another process is already at it.
   */
  public async run(now = new Date()): Promise<ISummaryRun | null> {
    if (!this.mailer.isSetUp()) return SummarySender.nothingDone()

    const runner = getDataSource().createQueryRunner()

    await runner.connect()

    try {
      const [{ locked }] = (await runner.query(
        `SELECT pg_try_advisory_lock(${LOCK}) AS locked`,
      )) as { locked: boolean }[]

      if (!locked) return null

      try {
        const done = SummarySender.nothingDone()

        for (const kind of SUMMARY_KINDS) {
          const ofKind = await this.sendDue(kind, now)

          done.sent += ofKind.sent
          done.nothing += ofKind.nothing
          done.missed += ofKind.missed
          done.failed += ofKind.failed
        }

        return done
      } finally {
        await runner.query(`SELECT pg_advisory_unlock(${LOCK})`)
      }
    } finally {
      await runner.release()
    }
  }

  private async sendDue(kind: SummaryKind, now: Date): Promise<ISummaryRun> {
    const done = SummarySender.nothingDone()
    const owners = await this.users.findWithSummaryTicked(kind)
    const recorded = await this.records.recorded(
      owners.map((owner) => owner.id),
      kind,
      new Date(now.getTime() - LOOK_BACK_DAYS[kind] * DAY_MS)
        .toISOString()
        .slice(0, 10),
    )
    const owed = (
      owner: User,
      tickedAt: number,
      { period, dueAt }: ISummaryDue,
    ) =>
      // A tick starts with the next summary due, not one already due.
      tickedAt < dueAt.getTime() &&
      !recorded.has(
        SummaryEmailRecordRepository.key(owner.id, kind, period.firstDay),
      )

    for (const owner of owners) {
      const { since, timeZone } = owner.summaryEmails
      const tickedAt = Date.parse(since?.[kind] ?? '')

      if (Number.isNaN(tickedAt) || !SummaryPeriod.isTimeZone(timeZone)) {
        continue
      }
      // An owner with no proven address is paused, not failing: nothing is
      // sent, recorded or logged until there is one. A wallet account is
      // there from the moment its profile email changes until the new one
      // is confirmed.
      const to = SummaryRecipient.proven(owner)

      if (!to) continue

      const due = SummarySchedule.latest(kind, now, timeZone)
      const before = SummarySchedule.before(kind, due)

      try {
        // The one before had its time to go out, and that time is over.
        if (owed(owner, tickedAt, before)) {
          done.missed += await this.lapse(owner, kind, before)
        }

        if (owed(owner, tickedAt, due)) {
          if (!this.planKeeps(owner, kind)) {
            await this.records.record(owner.id, kind, due.period, 'held')
          } else if (now.getTime() >= due.until.getTime()) {
            done.missed += await this.lapse(owner, kind, due)
          } else {
            done[await this.deliver(owner, to, kind, due, now)]++
          }
        }
      } catch (error) {
        done.failed++
        // The mailer has logged a refusal already; anything else is said
        // here, without the message, which can quote what it choked on.
        this.logger.warn('Summary email not sent', {
          kind,
          userId: owner.id,
          ...ErrorFormatter.forLog(error, true),
        })
      }
    }

    if (done.sent || done.missed || done.failed) {
      this.logger.info('Summary emails run', { kind, ...done })
    }

    return done
  }

  /**
   * Whether the owner's plan, as it is now that the summary is due, keeps
   * the whole of a kind's period ("Plans"). A monthly on the free plan
   * would show two weeks of its month, so it is held: not sent, and not
   * sent later either, whatever the plan becomes.
   */
  private planKeeps(owner: User, kind: SummaryKind): boolean {
    return !SummarySchedule.spansMonth(kind) || this.plan.keepsMonth(owner)
  }

  /**
   * Records a summary whose time to be sent is over, and says how many
   * were missed by it: none where the plan would have held it anyway.
   */
  private async lapse(
    owner: User,
    kind: SummaryKind,
    { period }: ISummaryDue,
  ): Promise<number> {
    const kept = this.planKeeps(owner, kind)

    await this.records.record(owner.id, kind, period, kept ? 'missed' : 'held')

    return kept ? 1 : 0
  }

  /**
   * Reads a due summary's figures and sends it, or records that its period
   * had nothing tracked.
   */
  private async deliver(
    owner: User,
    to: string,
    kind: SummaryKind,
    { period }: ISummaryDue,
    now: Date,
  ): Promise<'sent' | 'nothing'> {
    const mail = this.parameters.mail

    if (!mail) throw new Error('Mail is not set up')

    const figures = await this.figures.read(owner, period)

    if (!figures.projects.length) {
      await this.records.record(owner.id, kind, period, 'nothing')

      return 'nothing'
    }

    const token = this.links.unsubscribeToken(owner.id, kind)

    await this.mailer.send({
      kind: `summary-${kind}`,
      to,
      headers: {
        // The same for every attempt at this summary, so a second copy of
        // one that did leave can be dropped by the mail service.
        'Resend-Idempotency-Key': `summary-${kind}-${owner.id}-${period.firstDay}`,
        // A mail app's own Unsubscribe button: one POST there switches
        // this kind off (RFC 8058).
        'List-Unsubscribe': `<${SummaryLinks.unsubscribeOneClick(mail.publicUrl, token)}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
      ...SummaryEmail.of({
        kind,
        figures,
        period,
        language: owner.summaryEmails.language ?? 'en',
        readAt: now,
        publicUrl: mail.publicUrl,
        sentBecause: 'ticked',
        unsubscribeUrl: SummaryLinks.unsubscribePage(mail.publicUrl, token),
      }),
    })
    await this.records.record(owner.id, kind, period, 'sent', now)

    return 'sent'
  }

  private static nothingDone(): ISummaryRun {
    return { sent: 0, nothing: 0, missed: 0, failed: 0 }
  }
}
