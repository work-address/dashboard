import { HttpError } from 'routing-controllers'

/** Which of the confirmation link's two limits was met. */
export type SummaryConfirmLimit = 'too-soon' | 'daily-cap'

const MESSAGES: Record<SummaryConfirmLimit, string> = {
  'too-soon': 'You can send one confirmation link a minute',
  'daily-cap': 'You can send five confirmation links in 24 hours',
}

/**
 * A confirmation link that is not sent because the account has had its
 * share (docs/summary-emails.md, "Confirming a wallet account's email"):
 * one a minute, and five in any 24 hours. `reason` says which, for the tab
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
