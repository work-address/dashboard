/**
 * Summary emails in the demo (docs/summary-emails.md in the home repo, "The
 * demo"): what the Settings tab is told about an account, what it saves, and
 * its test button, answered as `SummaryEmailManager` answers them on the
 * API. The demo sends no email, and the tab says so when the button is
 * pressed; its own account opens with sample state.
 */
import { zonedMidnight, zonedParts } from '@work-address/statistics-core'

import { isEmailAddress } from '../lib/account-address'

import { DemoHttpError } from './statistics'

import type { Db, MockUser } from './db'

type SummaryEmailBlock = 'no-project' | 'no-email' | 'email-not-confirmed'

/** `SUMMARY_KINDS` in the API's model/summary-email.ts. */
const KINDS = ['daily'] as const

/** `SUMMARY_LANGUAGES` there. */
const LANGUAGES = new Set(['en', 'es', 'ja', 'ru', 'zh'])

/** One try at a test email a minute for an account: `SummaryTestLimit`. */
const EVERY_MS = 60_000
/** And five emails in any 24 hours: `SummaryEmailManager.sendTest`. */
const TESTS_A_DAY = 5
const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

/** A time zone by its standard name, such as `Europe/Lisbon`. */
const isTimeZone = (value: unknown): value is string => {
  // Names only: an offset such as `+01:00` is none, though `Intl` takes it.
  if (typeof value !== 'string' || !/^[A-Z_a-z]+(\/[\w+-]+)*$/.test(value)) {
    return false
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })

    return true
  } catch {
    return false
  }
}

const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)

/**
 * The daily that was last due, and when: at 8:00 on the owner's clock the
 * morning after its day (`SummarySchedule.daily`). The demo has no job, so
 * a daily that was due after the tick reads as sent on time.
 */
const lastDaily = (timeZone: string, now: number) => {
  const today = zonedParts(now, timeZone).day
  const dueToday = zonedMidnight(today, timeZone) + 8 * HOUR_MS
  const dueDay = now >= dueToday ? today : dayBefore(today)

  return {
    day: dayBefore(dueDay),
    dueAt: zonedMidnight(dueDay, timeZone) + 8 * HOUR_MS,
  }
}

/** Where the account's summaries go, and what stands in the way of one. */
const recipient = (
  db: Db,
  me: MockUser,
): { email: string | null; blockedBy: SummaryEmailBlock | null } => {
  const google = isEmailAddress(me.address)
  const email = google ? me.address : me.email || null
  // A closed project is still owned; a deleted one is not.
  const owns = db.projects.some(
    (project) => project.ownerId === me.id && !project.deletedAt,
  )

  if (!owns) {
    return { email, blockedBy: 'no-project' }
  }
  if (!email) {
    return { email, blockedBy: 'no-email' }
  }
  if (!google && me.confirmedEmail !== email) {
    return { email, blockedBy: 'email-not-confirmed' }
  }

  return { email, blockedBy: null }
}

/**
 * What the tab shows for an account. A Google account's address is its
 * email; a wallet account's is its profile email, once that is confirmed.
 * The demo's server always has mail set up.
 */
export function summaryEmailState(db: Db, me: MockUser, now = Date.now()) {
  const settings = me.summaryEmails ?? {}
  const tickedAt = Date.parse(settings.since?.daily ?? '')
  const last =
    settings.timeZone && !Number.isNaN(tickedAt)
      ? lastDaily(settings.timeZone, now)
      : null
  const sent = last !== null && tickedAt < last.dueAt

  return {
    ...recipient(db, me),
    timeZone: settings.timeZone ?? null,
    kinds: KINDS.map((kind) => ({
      kind,
      ticked: !Number.isNaN(tickedAt),
      lastSentAt: sent ? new Date(last.dueAt).toISOString() : null,
      latest: sent
        ? { firstDay: last.day, lastDay: last.day, outcome: 'sent' as const }
        : null,
    })),
  }
}

/**
 * Saves the tab. A kind is ticked only where a summary can be sent; one that
 * is already ticked stays, with the moment it was ticked.
 */
export function saveSummaryEmails(
  db: Db,
  me: MockUser,
  body: Record<string, unknown>,
  now = Date.now(),
): MockUser {
  const { kinds, timeZone, language, ...rest } = body

  if (
    Object.keys(rest).length > 0 ||
    !Array.isArray(kinds) ||
    new Set(kinds).size !== kinds.length ||
    kinds.some((kind) => !(KINDS as readonly unknown[]).includes(kind)) ||
    !isTimeZone(timeZone) ||
    typeof language !== 'string' ||
    !LANGUAGES.has(language)
  ) {
    throw new DemoHttpError(
      400,
      'The tab saves the kinds that are ticked, a time zone and a language',
    )
  }

  const before = me.summaryEmails?.since ?? {}
  const { blockedBy } = recipient(db, me)

  if (kinds.includes('daily') && !before.daily && blockedBy) {
    throw new DemoHttpError(
      409,
      'No summary can be sent to this account for now',
      blockedBy,
      'SummaryEmailUnavailableException',
    )
  }

  return {
    ...me,
    summaryEmails: {
      ...me.summaryEmails,
      since: kinds.includes('daily')
        ? { daily: before.daily ?? new Date(now).toISOString() }
        : {},
      timeZone,
      language,
    },
  }
}

/**
 * "Send a test email": refused as the API refuses it, and otherwise counted
 * as one of the account's five in 24 hours. Nothing is sent. Answers the
 * account with that count, to be saved.
 */
export function sendSummaryTest(
  db: Db,
  me: MockUser,
  body: Record<string, unknown>,
  now = Date.now(),
): MockUser {
  const { timeZone, language, ...rest } = body

  if (
    Object.keys(rest).length > 0 ||
    !isTimeZone(timeZone) ||
    typeof language !== 'string' ||
    !LANGUAGES.has(language)
  ) {
    throw new DemoHttpError(
      400,
      'A test email takes a time zone and one of the five languages',
    )
  }

  const { blockedBy } = recipient(db, me)

  if (blockedBy) {
    throw new DemoHttpError(
      409,
      'No summary can be sent to this account for now',
      blockedBy,
      'SummaryEmailUnavailableException',
    )
  }

  const tests = (me.summaryEmails?.tests ?? []).filter(
    (sentAt) => Date.parse(sentAt) > now - DAY_MS,
  )

  if (tests.length >= TESTS_A_DAY) {
    throw new SummaryTestLimited(
      'daily-cap',
      Math.ceil((Date.parse(tests[0]) + DAY_MS - now) / 1000),
    )
  }

  const sentAt = db.summaryTestAt[me.id]

  if (sentAt !== undefined && sentAt + EVERY_MS > now) {
    throw new SummaryTestLimited(
      'too-soon',
      Math.ceil((sentAt + EVERY_MS - now) / 1000),
    )
  }

  db.summaryTestAt[me.id] = now

  return {
    ...me,
    summaryEmails: {
      ...me.summaryEmails,
      tests: [...tests, new Date(now).toISOString()],
    },
  }
}

/** One of the test email's two limits, with when the next may go. */
export class SummaryTestLimited extends DemoHttpError {
  retryAfterSeconds: number

  constructor(reason: 'too-soon' | 'daily-cap', retryAfterSeconds: number) {
    super(
      429,
      reason === 'too-soon'
        ? 'You can send one test email a minute'
        : 'You can send five test emails in 24 hours',
      reason,
      'SummaryTestLimitedException',
    )
    this.retryAfterSeconds = retryAfterSeconds
  }
}
