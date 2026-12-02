import { injectable } from 'inversify'

import SummaryTestLimitedException from '@/exception/summary-test-limited-exception'

/** One test email a minute for an account. */
const EVERY_MS = 60_000
/** Accounts remembered before those whose minute is over are let go. */
const MAX_ACCOUNTS = 10_000

/**
 * How often an account may try to send itself a test summary
 * (docs/summary-emails.md, "The test email"): once a minute. Kept in this
 * process, as the shared report's limit is: it is a brake on one account,
 * not a count that has to agree between instances. The five a day an
 * account may send are counted with the account, in the database.
 */
@injectable()
export class SummaryTestLimit {
  /** When each account last sent one. */
  private readonly sentAt = new Map<string, number>()

  /** Takes the account's test for this minute, or refuses with 429. */
  public take(userId: string, now = Date.now()): void {
    const retryAfter = this.retryAfterSeconds(userId, now)

    if (retryAfter > 0) this.refuse(retryAfter)

    this.sentAt.set(userId, now)
    if (this.sentAt.size > MAX_ACCOUNTS) this.forgetOld(now)
  }

  /** Says no, in the words of what is being limited. */
  protected refuse(retryAfterSeconds: number): never {
    throw new SummaryTestLimitedException('too-soon', retryAfterSeconds)
  }

  /** Seconds until the account may send another; none when it may now. */
  public retryAfterSeconds(userId: string, now = Date.now()): number {
    const sentAt = this.sentAt.get(userId)

    return sentAt === undefined
      ? 0
      : Math.max(0, Math.ceil((sentAt + EVERY_MS - now) / 1000))
  }

  /** Drops the accounts whose minute is over; all of them in a flood. */
  private forgetOld(now: number): void {
    for (const [userId, sentAt] of this.sentAt) {
      if (sentAt + EVERY_MS <= now) this.sentAt.delete(userId)
    }
    if (this.sentAt.size > MAX_ACCOUNTS) this.sentAt.clear()
  }
}
