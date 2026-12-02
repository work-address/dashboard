import { injectable } from 'inversify'

import SummaryConfirmLimitedException from '@/exception/summary-confirm-limited-exception'
import { SummaryTestLimit } from '@/service/summary-test-limit'

/**
 * How often an account may ask for a confirmation link
 * (docs/summary-emails.md, "Confirming a wallet account's email"): once a
 * minute, so the button cannot flood a mailbox. Kept in this process, as
 * the test email's minute is; the five a day are counted with the account.
 */
@injectable()
export class SummaryConfirmLimit extends SummaryTestLimit {
  protected refuse(retryAfterSeconds: number): never {
    throw new SummaryConfirmLimitedException('too-soon', retryAfterSeconds)
  }
}
