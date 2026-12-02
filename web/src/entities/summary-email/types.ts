/** The languages a summary email is written in: the dashboard's five. */
export const SUMMARY_LANGUAGES = ['en', 'es', 'ja', 'ru', 'zh'] as const

export type SummaryLanguage = (typeof SUMMARY_LANGUAGES)[number]

/**
 * Why no summary email can go to an account for now: the server has no mail
 * set up, the account owns no project, a wallet account has no email on its
 * profile, or that email is not confirmed.
 */
export type SummaryEmailBlock =
  | 'mail-not-set-up'
  | 'no-project'
  | 'no-email'
  | 'email-not-confirmed'

/** What the Settings tab is told about summary emails for the account. */
export type SummaryEmailState = {
  /** Where its summaries go; null where the account has no email. */
  email: string | null
  /** Null when a summary can be sent. */
  blockedBy: SummaryEmailBlock | null
}

/** What "Send a test email" asks for. */
export type SummaryTestRequest = {
  /** The time zone whose yesterday the test covers, by its standard name. */
  timeZone: string
  language: SummaryLanguage
}

/**
 * How "Send a test email" did not go: one was sent in the last minute, no
 * summary can go to the account, the mail server refused it (`reason` is the
 * server's code for why, such as `EAUTH`), or anything else.
 */
export type SummaryTestFailure =
  | { kind: 'too-soon' }
  | { kind: 'blocked' }
  | { kind: 'refused'; reason: string }
  | { kind: 'failed' }
