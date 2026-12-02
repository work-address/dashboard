import { inject, injectable } from 'inversify'

import { getDataSource } from '@/connector/data-source'
import { User } from '@/entity/user'
import { IConfigParameters } from '@/model/config'
import { ILogger } from '@/model/logging'
import { SummaryKind } from '@/model/summary-email'
import { SummaryEmailRecordRepository } from '@/repository/summary-email-record-repository'
import { UserRepository } from '@/repository/user-repository'
import { AccountAddress } from '@/service/account-address'
import { ErrorFormatter } from '@/service/error-formatter'
import { Mailer } from '@/service/mailer'
import { SummaryEmail } from '@/service/summary-email'
import { SummaryFigures } from '@/service/summary-figures'
import { SummaryPeriod } from '@/service/summary-period'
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

/**
 * The timed job (docs/summary-emails.md, "The timed job"): each run sends
 * the summary emails that are due and records what became of each.
 *
 * A summary is due when it is past 8:00 in its owner's time zone on the
 * morning after its period, the kind was ticked before that moment, and
 * there is no record of it. One that cannot go out is tried again on every
 * run until the next is due, and then recorded as missed. The record is
 * written after the email has left, so a crash in between sends it twice
 * rather than never; the email carries a key that lets the mail service
 * drop the second.
 */
@injectable()
export class SummarySender {
  @inject('ILogger') protected logger: ILogger
  @inject('Mailer') protected mailer: Mailer
  @inject('parameters') protected parameters: IConfigParameters
  @inject('SummaryEmailRecordRepository')
  protected records: SummaryEmailRecordRepository
  @inject('SummaryFigures') protected figures: SummaryFigures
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
        return await this.sendDue('daily', now)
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
    // No daily in its window, or just out of it, is older than this.
    const recorded = await this.records.recorded(
      owners.map((owner) => owner.id),
      kind,
      new Date(now.getTime() - 5 * 86_400_000).toISOString().slice(0, 10),
    )
    const has = (owner: User, { period }: ISummaryDue) =>
      recorded.has(
        SummaryEmailRecordRepository.key(owner.id, kind, period.firstDay),
      )

    for (const owner of owners) {
      const { since, timeZone } = owner.summaryEmails
      const tickedAt = Date.parse(since?.[kind] ?? '')

      if (Number.isNaN(tickedAt) || !SummaryPeriod.isTimeZone(timeZone)) {
        continue
      }

      const due = SummarySchedule.daily(now, timeZone)
      const before = SummarySchedule.before(due)

      try {
        // The one before had its day to go out, and that day is over.
        if (tickedAt < before.dueAt.getTime() && !has(owner, before)) {
          await this.records.record(owner.id, kind, before.period, 'missed')
          done.missed++
        }

        // A tick starts with the next summary due, not one already due.
        if (tickedAt < due.dueAt.getTime() && !has(owner, due)) {
          done[await this.deliver(owner, kind, due, now)]++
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
   * Reads a due summary's figures and sends it, or records that its period
   * had nothing tracked. An owner with no proven address gets nothing, and
   * no record: the summary stays due until its day is over.
   */
  private async deliver(
    owner: User,
    kind: SummaryKind,
    { period }: ISummaryDue,
    now: Date,
  ): Promise<'sent' | 'nothing' | 'failed'> {
    const mail = this.parameters.mail

    if (!mail || !AccountAddress.isEmail(owner.address ?? '')) return 'failed'

    const figures = await this.figures.read(owner, period)

    if (!figures.projects.length) {
      await this.records.record(owner.id, kind, period, 'nothing')

      return 'nothing'
    }

    await this.mailer.send({
      kind: `summary-${kind}`,
      to: owner.address,
      // The same for every attempt at this summary, so a second copy of one
      // that did leave can be dropped by the mail service.
      headers: {
        'Resend-Idempotency-Key': `summary-${kind}-${owner.id}-${period.firstDay}`,
      },
      ...SummaryEmail.daily({
        figures,
        period,
        language: owner.summaryEmails.language ?? 'en',
        readAt: now,
        publicUrl: mail.publicUrl,
        sentBecause: 'ticked',
      }),
    })
    await this.records.record(owner.id, kind, period, 'sent', now)

    return 'sent'
  }

  private static nothingDone(): ISummaryRun {
    return { sent: 0, nothing: 0, missed: 0, failed: 0 }
  }
}
