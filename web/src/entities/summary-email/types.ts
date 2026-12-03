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

/**
 * The kinds of summary an owner can tick: yesterday, the week from Monday
 * to Sunday, and the calendar month before.
 */
export const SUMMARY_KINDS = ['daily', 'weekly', 'monthly'] as const

export type SummaryKind = (typeof SUMMARY_KINDS)[number]

/** One kind of summary on the tab: its tick, and what was last sent. */
export type SummaryKindState = {
  kind: SummaryKind
  ticked: boolean
  /**
   * Why this kind alone cannot be ticked, or is not sent while it is: the
   * monthly needs a plan that keeps a month. Null when nothing does.
   */
  blockedBy: 'needs-premium' | null
  /** When the last one was sent, as an ISO instant. */
  lastSentAt: string | null
  /**
   * What became of the latest period a summary was due for: it was sent,
   * nothing was tracked so none was, it could not be delivered, or it was
   * held back because the plan did not keep its period. The days are the
   * owner's, `yyyy-MM-dd`, both included.
   */
  latest: {
    firstDay: string
    lastDay: string
    outcome: 'sent' | 'nothing' | 'missed' | 'held'
  } | null
}

/** What the Settings tab is told about summary emails for the account. */
export type SummaryEmailState = {
  /** Where its summaries go; null where the account has no email. */
  email: string | null
  /**
   * Whether that address is proven the account's own: always for a Google
   * account, and for a wallet account once its profile email is confirmed.
   */
  emailConfirmed: boolean
  /** Null when a summary can be sent. */
  blockedBy: SummaryEmailBlock | null
  /** Null until the tab is first saved. */
  timeZone: string | null
  kinds: SummaryKindState[]
}

/** What the tab saves. */
export type SummarySettings = {
  /** The kinds that are ticked. */
  kinds: SummaryKind[]
  timeZone: string
  /** The language the dashboard is showing: summaries are written in it. */
  language: SummaryLanguage
}

/** What "Send a test email" asks for. */
export type SummaryTestRequest = {
  /** The time zone whose yesterday the test covers, by its standard name. */
  timeZone: string
  language: SummaryLanguage
}

/**
 * How "Send a test email" did not go: one was tried in the last minute, five
 * were sent in the last 24 hours, no summary can go to the account, the mail server refused it (`reason` is the
 * server's code for why, such as `EAUTH`), or anything else.
 */
export type SummaryTestFailure =
  | { kind: 'too-soon' }
  | { kind: 'capped' }
  /** The mailbox had its confirmation links for the day, whoever asked. */
  | { kind: 'address-capped' }
  /** The server had its test and confirmation emails for the day. */
  | { kind: 'server-capped' }
  | { kind: 'blocked' }
  | { kind: 'refused'; reason: string }
  | { kind: 'failed' }
