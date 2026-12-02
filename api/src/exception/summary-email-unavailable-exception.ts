import { HttpError } from 'routing-controllers'

import { SummaryEmailBlock, SummaryKindBlock } from '@/model/summary-email'

const MESSAGES: Record<SummaryEmailBlock | SummaryKindBlock, string> = {
  'mail-not-set-up': "This server isn't set up to send email",
  'no-project': "Summaries cover projects you own. You don't own one yet",
  'no-email': 'Add an email on the Profile tab to get summaries',
  'email-not-confirmed': "This account's email isn't confirmed yet",
  'needs-premium':
    'The free plan shows the last 14 days, so the monthly summary needs Premium',
}

/**
 * No summary email, or none of one kind, can go to this account for now
 * (docs/summary-emails.md, "The dashboard" and "Plans"). 409: nothing is wrong with the
 * request, and it will go through once the server or the account changes.
 * `reason` is for the tab that says which.
 */
class SummaryEmailUnavailableException extends HttpError {
  public static NAME = 'SummaryEmailUnavailableException'

  constructor(public readonly reason: SummaryEmailBlock | SummaryKindBlock) {
    super(409, MESSAGES[reason])

    Object.setPrototypeOf(this, SummaryEmailUnavailableException.prototype)
    this.name = SummaryEmailUnavailableException.NAME
  }
}

export default SummaryEmailUnavailableException
