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
