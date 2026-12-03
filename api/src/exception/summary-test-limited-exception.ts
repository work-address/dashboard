import { HttpError } from 'routing-controllers'

/** Which of the test email's limits was met. */
export type SummaryTestLimit = 'too-soon' | 'daily-cap' | 'server-cap'

const MESSAGES: Record<SummaryTestLimit, string> = {
  'too-soon': 'You can send one test email a minute',
  'daily-cap': 'You can send five test emails in 24 hours',
  'server-cap':
    'This server has sent all the test and confirmation emails it allows for now',
}

/**
 * A test summary email that is not sent because the account has had its
 * share (docs/summary-emails.md, "The test email"), one try a minute and
 * five emails in any 24 hours, or because the server has had its own
 * (`SummaryMailBudget`). `reason` says which, for the tab that says
 * so, and `retryAfterSeconds` when the next one may go.
 */
class SummaryTestLimitedException extends HttpError {
  public static NAME = 'SummaryTestLimitedException'

  constructor(
    public readonly reason: SummaryTestLimit,
    public readonly retryAfterSeconds: number,
  ) {
    super(429, MESSAGES[reason])

    Object.setPrototypeOf(this, SummaryTestLimitedException.prototype)
    this.name = SummaryTestLimitedException.NAME
  }
}

export default SummaryTestLimitedException
