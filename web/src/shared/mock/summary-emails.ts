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
const KINDS = ['daily', 'weekly', 'monthly'] as const

type Kind = (typeof KINDS)[number]

/** `SUMMARY_LANGUAGES` there. */
const LANGUAGES = new Set(['en', 'es', 'ja', 'ru', 'zh'])

/** One try at a test email a minute for an account: `SummaryTestLimit`. */
const EVERY_MS = 60_000
/** And five emails in any 24 hours: `SummaryEmailManager.sendTest`. */
const TESTS_A_DAY = 5
/** Whoever asks: `SummaryMailBudget`. */
const CONFIRMS_TO_MAILBOX = 5
const SENDS_BY_SERVER = 40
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

const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10)

/** The latest day, this one or before it, that a kind is sent on. */
const sendDay = (kind: Kind, day: string) => {
  if (kind === 'monthly') {
    return `${day.slice(0, 8)}01`
  }
  if (kind === 'daily') {
    return day
  }

  // Monday: one day back from Tuesday, six from Sunday.
  return shift(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
}

/**
 * The summary of a kind that was last due, and when: at 8:00 on the owner's
 * clock the morning after its period (`SummarySchedule.latest`). A daily
 * covers the day before, a weekly Monday to Sunday, a monthly the calendar
 * month before. The demo has no job, so one that was due after the tick
 * reads as sent on time.
 */
const lastDue = (kind: Kind, timeZone: string, now: number) => {
  const eight = (day: string) => zonedMidnight(day, timeZone) + 8 * HOUR_MS
  const today = zonedParts(now, timeZone).day
  const sentOn = sendDay(kind, now >= eight(today) ? today : shift(today, -1))
  const lastDay = shift(sentOn, -1)

  return {
    firstDay:
      kind === 'daily'
        ? lastDay
        : kind === 'weekly'
          ? shift(sentOn, -7)
          : `${lastDay.slice(0, 8)}01`,
    lastDay,
    dueAt: eight(sentOn),
  }
}

/**
 * What stands in the way of one kind alone: the monthly needs a plan that
 * keeps a month (`SummaryEmailManager.kindBlock`).
 */
const kindBlock = (me: MockUser, kind: Kind) =>
  kind === 'monthly' && !me.premium ? ('needs-premium' as const) : null

/**
 * Whether a wallet account's profile email is the one it confirmed, however
 * it is spelled (`SummaryRecipient.proven`).
 */
const isConfirmed = (me: MockUser) =>
  Boolean(me.email) &&
  Boolean(me.confirmedEmail) &&
  me.email?.trim().toLowerCase() === me.confirmedEmail?.trim().toLowerCase()

/** Where the account's summaries go, and what stands in the way of one. */
const recipient = (
  db: Db,
  me: MockUser,
): {
  email: string | null
  emailConfirmed: boolean
  blockedBy: SummaryEmailBlock | null
} => {
  const google = isEmailAddress(me.address)
  const email = google ? me.address : me.email || null
  const emailConfirmed = google || isConfirmed(me)
  const to = { email, emailConfirmed }
  // A closed project is still owned; a deleted one is not.
  const owns = db.projects.some(
    (project) => project.ownerId === me.id && !project.deletedAt,
  )

  if (!owns) {
    return { ...to, blockedBy: 'no-project' }
  }
  if (!email) {
    return { ...to, blockedBy: 'no-email' }
  }
  if (!emailConfirmed) {
    return { ...to, blockedBy: 'email-not-confirmed' }
  }

  return { ...to, blockedBy: null }
}

/**
 * What the tab shows for an account. A Google account's address is its
 * email; a wallet account's is its profile email, once that is confirmed.
 * The demo's server always has mail set up.
 */
export function summaryEmailState(db: Db, me: MockUser, now = Date.now()) {
  const settings = me.summaryEmails ?? {}

  return {
    ...recipient(db, me),
    timeZone: settings.timeZone ?? null,
    kinds: KINDS.map((kind) => {
      const tickedAt = Date.parse(settings.since?.[kind] ?? '')
      const blockedBy = kindBlock(me, kind)
      const last =
        settings.timeZone && !Number.isNaN(tickedAt) && !blockedBy
          ? lastDue(kind, settings.timeZone, now)
          : null
      const sent = last !== null && tickedAt < last.dueAt

      return {
        kind,
        ticked: !Number.isNaN(tickedAt),
        blockedBy,
        lastSentAt: sent ? new Date(last.dueAt).toISOString() : null,
        latest: sent
          ? {
              firstDay: last.firstDay,
              lastDay: last.lastDay,
              outcome: 'sent' as const,
            }
          : null,
      }
    }),
  }
}

/**
 * Saves the tab. A kind is ticked only where a summary can be sent, on a
 * plan that keeps its period; one that is already ticked stays, with the
 * moment it was ticked.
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
  const ticked = kinds as Kind[]
  const added = ticked.filter((kind) => !before[kind])
  // The account's own reason first, then a kind's.
  const reason =
    added.length > 0
      ? (recipient(db, me).blockedBy ??
        added.map((kind) => kindBlock(me, kind)).find(Boolean))
      : null

  if (reason) {
    throw new DemoHttpError(
      409,
      'No summary can be sent to this account for now',
      reason,
      'SummaryEmailUnavailableException',
    )
  }

  return {
    ...me,
    summaryEmails: {
      ...me.summaryEmails,
      since: Object.fromEntries(
        ticked.map((kind) => [
          kind,
          before[kind] ?? new Date(now).toISOString(),
        ]),
      ),
      timeZone,
      language,
    },
  }
}

/** Letters' case and a `+tag` make no other mailbox. */
const mailboxOf = (address: string) =>
  address
    .trim()
    .toLowerCase()
    .replace(/\+[^@]*(?=@)/, '')

/**
 * Refuses an email the API's `SummaryMailBudget` would: one mailbox gets five
 * confirmation links in any 24 hours whoever asks, and the server sends 40
 * test emails and links in all.
 */
function checkMail(
  db: Db,
  kind: 'test' | 'confirm',
  address: string,
  now: number,
) {
  db.summaryMail = db.summaryMail.filter(({ at }) => at > now - DAY_MS)

  const what = kind === 'test' ? 'test' : 'confirmation'
  const toMailbox = db.summaryMail.filter(
    (mail) => mail.kind === 'confirm' && mail.mailbox === mailboxOf(address),
  )
  const wait = (counted: { at: number }[], limit: number) =>
    Math.ceil((counted[counted.length - limit].at + DAY_MS - now) / 1000)

  if (kind === 'confirm' && toMailbox.length >= CONFIRMS_TO_MAILBOX) {
    throw new SummaryTestLimited(
      'address-cap',
      wait(toMailbox, CONFIRMS_TO_MAILBOX),
      what,
    )
  }
  if (db.summaryMail.length >= SENDS_BY_SERVER) {
    throw new SummaryTestLimited(
      'server-cap',
      wait(db.summaryMail, SENDS_BY_SERVER),
      what,
    )
  }
}

/** Counts one that went. */
const spendMail = (
  db: Db,
  kind: 'test' | 'confirm',
  address: string,
  now: number,
) => db.summaryMail.push({ kind, mailbox: mailboxOf(address), at: now })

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

  checkMail(db, 'test', recipient(db, me).email ?? '', now)

  const sentAt = db.summaryTestAt[me.id]

  if (sentAt !== undefined && sentAt + EVERY_MS > now) {
    throw new SummaryTestLimited(
      'too-soon',
      Math.ceil((sentAt + EVERY_MS - now) / 1000),
    )
  }

  db.summaryTestAt[me.id] = now
  spendMail(db, 'test', recipient(db, me).email ?? '', now)

  return {
    ...me,
    summaryEmails: {
      ...me.summaryEmails,
      tests: [...tests, new Date(now).toISOString()],
    },
  }
}

/**
 * "Send confirmation link": refused as the API refuses it, and otherwise
 * counted as one of the account's five in 24 hours. Nothing is sent, so the
 * address stays unconfirmed in the demo; the tab says the demo sends no
 * email. Answers the account with that count, to be saved.
 */
export function sendSummaryConfirmation(
  db: Db,
  me: MockUser,
  body: Record<string, unknown>,
  now = Date.now(),
): MockUser {
  const { language, ...rest } = body

  if (
    Object.keys(rest).length > 0 ||
    typeof language !== 'string' ||
    !LANGUAGES.has(language)
  ) {
    throw new DemoHttpError(
      400,
      'A confirmation link takes one of the five languages',
    )
  }
  if (isEmailAddress(me.address) || isConfirmed(me)) {
    throw new DemoHttpError(409, 'This address is already confirmed')
  }
  if (!me.email) {
    throw new DemoHttpError(
      409,
      'No summary can be sent to this account for now',
      'no-email',
      'SummaryEmailUnavailableException',
    )
  }

  const confirms = (me.summaryEmails?.confirms ?? []).filter(
    (sentAt) => Date.parse(sentAt) > now - DAY_MS,
  )

  if (confirms.length >= TESTS_A_DAY) {
    throw new SummaryTestLimited(
      'daily-cap',
      Math.ceil((Date.parse(confirms[0]) + DAY_MS - now) / 1000),
      'confirmation',
    )
  }

  checkMail(db, 'confirm', me.email, now)

  const sentAt = db.summaryConfirmAt[me.id]

  if (sentAt !== undefined && sentAt + EVERY_MS > now) {
    throw new SummaryTestLimited(
      'too-soon',
      Math.ceil((sentAt + EVERY_MS - now) / 1000),
      'confirmation',
    )
  }

  db.summaryConfirmAt[me.id] = now
  spendMail(db, 'confirm', me.email, now)

  return {
    ...me,
    summaryEmails: {
      ...me.summaryEmails,
      confirms: [...confirms, new Date(now).toISOString()],
    },
  }
}

/**
 * A link from a summary email that the demo cannot know: it sends none, so
 * every such link is answered as the API answers one it did not write.
 */
export function unknownSummaryLink(): never {
  throw new DemoHttpError(404, 'This link is not known')
}

/**
 * One of the limits on a test email or a confirmation link, with when the
 * next may go.
 */
export class SummaryTestLimited extends DemoHttpError {
  retryAfterSeconds: number

  constructor(
    reason: 'too-soon' | 'daily-cap' | 'address-cap' | 'server-cap',
    retryAfterSeconds: number,
    what: 'test' | 'confirmation' = 'test',
  ) {
    const each = what === 'test' ? 'test email' : 'confirmation link'

    super(
      429,
      {
        'too-soon': `You can send one ${each} a minute`,
        'daily-cap': `You can send five ${each}s in 24 hours`,
        'address-cap': 'Too many confirmation links were sent to this address',
        'server-cap':
          'This server has sent all the test and confirmation emails it allows for now',
      }[reason],
      reason,
      what === 'test'
        ? 'SummaryTestLimitedException'
        : 'SummaryConfirmLimitedException',
    )
    this.retryAfterSeconds = retryAfterSeconds
  }
}
