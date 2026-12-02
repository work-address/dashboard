/**
 * Summary emails in the demo (docs/summary-emails.md in the home repo, "The
 * demo"): what the Settings tab is told about an account, and its test
 * button, answered as `SummaryEmailManager` answers them on the API. The
 * demo sends no email, and the tab says so when the button is pressed.
 */
import { isEmailAddress } from '../lib/account-address'

import { DemoHttpError } from './statistics'

import type { Db, MockUser } from './db'

type SummaryEmailBlock = 'no-project' | 'no-email' | 'email-not-confirmed'

/** `SUMMARY_LANGUAGES` in the API's model/summary-email.ts. */
const LANGUAGES = new Set(['en', 'es', 'ja', 'ru', 'zh'])

/** One test email a minute for an account: `SummaryTestLimit`. */
const EVERY_MS = 60_000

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

/**
 * Where an account's summaries go, and what stands in the way of sending
 * one. A Google account's address is its email; a wallet account's is its
 * profile email, once that is confirmed. The demo's server always has mail
 * set up.
 */
export function summaryEmailState(
  db: Db,
  me: MockUser,
): { email: string | null; blockedBy: SummaryEmailBlock | null } {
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

/** Seconds until this account may send itself another test. */
export const summaryTestRetryAfter = (
  db: Db,
  me: MockUser,
  now = Date.now(),
): number => {
  const sentAt = db.summaryTestAt[me.id]

  return sentAt === undefined
    ? 0
    : Math.max(0, Math.ceil((sentAt + EVERY_MS - now) / 1000))
}

/**
 * "Send a test email": refused as the API refuses it, and otherwise taken as
 * the account's one test for the minute. Nothing is sent.
 */
export function sendSummaryTest(
  db: Db,
  me: MockUser,
  body: Record<string, unknown>,
  now = Date.now(),
): void {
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

  const { blockedBy } = summaryEmailState(db, me)

  if (blockedBy) {
    throw new DemoHttpError(
      409,
      'No summary can be sent to this account for now',
      blockedBy,
      'SummaryEmailUnavailableException',
    )
  }
  if (summaryTestRetryAfter(db, me, now) > 0) {
    throw new DemoHttpError(429, 'RATE_LIMITED')
  }

  db.summaryTestAt[me.id] = now
}
