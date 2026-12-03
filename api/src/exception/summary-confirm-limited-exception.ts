import { HttpError } from 'routing-controllers'

/** Which of the confirmation link's limits was met. */
export type SummaryConfirmLimit =
  | 'too-soon'
  | 'daily-cap'
  | 'address-cap'
  | 'server-cap'

const MESSAGES: Record<SummaryConfirmLimit, string> = {
  'too-soon': 'You can send one confirmation link a minute',
  'daily-cap': 'You can send five confirmation links in 24 hours',
  'address-cap': 'Too many confirmation links were sent to this address',
  'server-cap':
    'This server has sent all the test and confirmation emails it allows for now',
}

/**
 * A confirmation link that is not sent because the account has had its
 * share (docs/summary-emails.md, "Confirming a wallet account's email"):
 * one a minute, and five in any 24 hours. Or because the mailbox or the
 * server has had its own (`SummaryMailBudget`). `reason` says which, for the tab
 * that says so, and `retryAfterSeconds` when the next one may go.
 */
class SummaryConfirmLimitedException extends HttpError {
  public static NAME = 'SummaryConfirmLimitedException'

  constructor(
    public readonly reason: SummaryConfirmLimit,
    public readonly retryAfterSeconds: number,
  ) {
    super(429, MESSAGES[reason])

    Object.setPrototypeOf(this, SummaryConfirmLimitedException.prototype)
    this.name = SummaryConfirmLimitedException.NAME
  }
}

export default SummaryConfirmLimitedException
