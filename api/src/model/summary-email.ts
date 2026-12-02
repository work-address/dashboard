/**
 * The days a summary email covers, on its owner's calendar. Closed: the last
 * day is over when the summary is read.
 */
export interface ISummaryPeriod {
  /** `YYYY-MM-DD`. */
  firstDay: string
  /** `YYYY-MM-DD`, included. The same day as the first for a daily summary. */
  lastDay: string
  timeZone: string
}

/** An agent's working time on one project, under the person who runs it. */
export interface ISummaryAgent {
  id: string
  /** Empty once the agent is off its person's list. */
  name: string
  seconds: number
}

/** One person on one project, with the agents they run there. */
export interface ISummaryPerson {
  id: string
  /** As the Dashboard names them to the owner: their name, or their address. */
  name: string
  /** Null where their agents have time and they tracked none. */
  seconds: number | null
  /** By name. */
  agents: ISummaryAgent[]
}

export interface ISummaryProject {
  id: string
  title: string
  peopleSeconds: number
  agentsSeconds: number
  /** By name, never by time: a breakdown, not a ranking. */
  people: ISummaryPerson[]
}

/**
 * What a summary email says (docs/summary-emails.md, "What is in it"):
 * tracked time only, on the projects its owner owns. People's time and
 * agents' time are two figures at every level and are never added together.
 */
export interface ISummaryFigures {
  peopleSeconds: number
  agentsSeconds: number
  /** The projects with time in the period, most people's time first. */
  projects: ISummaryProject[]
}

/** The languages a summary email is written in: the dashboard's five. */
export const SUMMARY_LANGUAGES = ['en', 'es', 'ja', 'ru', 'zh'] as const

export type SummaryLanguage = (typeof SUMMARY_LANGUAGES)[number]

/** A summary email, ready to hand to the mailer. */
export interface ISummaryEmailContent {
  /** Names the kind and the period, and carries no figures. */
  subject: string
  /** What a mail app shows beside the subject: both totals. */
  preview: string
  /** The plain-text copy. */
  text: string
  html: string
}

/**
 * Why no summary can go to an account for now, in the order they are told:
 * the server's own reason first, then the account's.
 *
 * - `mail-not-set-up`: the server has no mail settings.
 * - `no-project`: the account owns no project; closed ones count, deleted
 *   ones do not.
 * - `no-email`: a wallet account with no email on its profile.
 * - `email-not-confirmed`: a wallet account whose profile email is not proven
 *   its own.
 */
export const SUMMARY_EMAIL_BLOCKS = [
  'mail-not-set-up',
  'no-project',
  'no-email',
  'email-not-confirmed',
] as const

export type SummaryEmailBlock = (typeof SUMMARY_EMAIL_BLOCKS)[number]

/**
 * The kinds of summary an owner can tick: yesterday, the week from Monday
 * to Sunday, and the calendar month before.
 */
export const SUMMARY_KINDS = ['daily', 'weekly', 'monthly'] as const

export type SummaryKind = (typeof SUMMARY_KINDS)[number]

/**
 * What an account has chosen on the Email summaries tab. Kept with the
 * account and shown to nobody else.
 */
export interface ISummarySettings {
  /**
   * When each ticked kind was ticked, as an ISO instant; a kind that is
   * absent is unticked. A summary that was already due at that moment is
   * not sent.
   */
  since?: Partial<Record<SummaryKind, string>>
  /** The time zone the owner's days and their 8:00 are told in. */
  timeZone?: string
  /** The language the dashboard was showing when the tab was last saved. */
  language?: SummaryLanguage
  /**
   * When the account's last test emails were accepted by the mail server,
   * as ISO instants, oldest first: at most five in any 24 hours.
   */
  tests?: string[]
  /**
   * The profile email a wallet account proved its own through a link sent
   * to it, in lower case. Summaries go to the profile email only while it
   * is this one.
   */
  confirmedEmail?: string
  /**
   * The confirmation link that was last sent and not yet used: the hash of
   * its secret, never the secret, the address it was sent to, and when it
   * stops working. A new link replaces it.
   */
  confirm?: { hash: string; email: string; expiresAt: string }
  /**
   * When the account's last confirmation emails were accepted by the mail
   * server, as ISO instants, oldest first: at most five in any 24 hours.
   */
  confirms?: string[]
}

/**
 * What became of one summary: it was sent, nothing was tracked in its period
 * so none was, it could not be delivered while it was still due, or it was
 * held back because its owner's plan did not keep its whole period when it
 * came due.
 */
export const SUMMARY_OUTCOMES = ['sent', 'nothing', 'missed', 'held'] as const

export type SummaryOutcome = (typeof SUMMARY_OUTCOMES)[number]

/**
 * Why one kind cannot be ticked, or is not sent while it is, where the
 * others can be:
 *
 * - `needs-premium`: the monthly on a plan that keeps less than a month.
 */
export const SUMMARY_KIND_BLOCKS = ['needs-premium'] as const

export type SummaryKindBlock = (typeof SUMMARY_KIND_BLOCKS)[number]

/** One kind of summary on the tab: its tick, and what was last sent. */
export interface ISummaryKindState {
  kind: SummaryKind
  ticked: boolean
  /** Null when nothing of the kind's own stands in the way. */
  blockedBy: SummaryKindBlock | null
  /** When the last one was sent, as an ISO instant. */
  lastSentAt: string | null
  /** What became of the latest period this account had a summary due for. */
  latest: {
    firstDay: string
    lastDay: string
    outcome: SummaryOutcome
  } | null
}

/** What the Settings tab shows of summary emails for an account. */
export interface ISummaryEmailState {
  /**
   * Where the account's summaries go: a Google account's address, or a
   * wallet account's profile email. Null where it has none.
   */
  email: string | null
  /**
   * Whether that address is proven the account's own: always for a Google
   * account, and for a wallet account once its profile email is confirmed.
   */
  emailConfirmed: boolean
  /** Null when a summary can be sent to the account. */
  blockedBy: SummaryEmailBlock | null
  /** Null until the tab is first saved: the field then shows the browser's. */
  timeZone: string | null
  kinds: ISummaryKindState[]
}
