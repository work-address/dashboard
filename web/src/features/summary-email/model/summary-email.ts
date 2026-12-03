import { zonedParts } from '@work-address/statistics-core'

import {
  SUMMARY_LANGUAGES,
  type SummaryEmailState,
  type SummaryKind,
  type SummaryKindState,
  type SummaryLanguage,
  type SummaryTestFailure,
  type SummaryTestRequest,
} from '@/entities/summary-email'

/** Words to show, as a translation key and what goes into it. */
export type SummaryMessage = {
  key: string
  values?: Record<string, string>
}

const BLOCK_KEYS = {
  'mail-not-set-up': 'summaryEmails.blocked.mailNotSetUp',
  'no-project': 'summaryEmails.blocked.noProject',
  'no-email': 'summaryEmails.blocked.noEmail',
  'email-not-confirmed': 'summaryEmails.blocked.emailNotConfirmed',
} as const

const isSummaryLanguage = (value: string): value is SummaryLanguage =>
  (SUMMARY_LANGUAGES as readonly string[]).includes(value)

/** The dashboard's language as one a summary can be written in. */
export const toSummaryLanguage = (shownLanguage: string): SummaryLanguage => {
  const language = shownLanguage.toLowerCase().split('-')[0]

  return isSummaryLanguage(language) ? language : 'en'
}

/**
 * What "Send a test email" asks for: the test in the language the dashboard
 * is showing, about yesterday in the time zone the field shows.
 */
export const getSummaryTestRequest = (
  shownLanguage: string,
  timeZone?: string,
): SummaryTestRequest => ({
  language: toSummaryLanguage(shownLanguage),
  timeZone: timeZone || 'UTC',
})

/** What the owner has changed on the tab and not yet saved. */
export type SummaryEdits = {
  kinds?: SummaryKind[]
  timeZone?: string
}

/** What the tab's fields show, and what "Save changes" would save. */
export type SummaryForm = {
  /** The kinds that are ticked. */
  kinds: SummaryKind[]
  timeZone: string
}

/**
 * The tab's fields: what is stored, with the owner's unsaved changes over
 * it. Until a time zone is saved the field shows the browser's, so an owner
 * who never touches it still gets the right morning.
 */
export const getSummaryForm = (
  state: SummaryEmailState,
  edits: SummaryEdits,
  browserTimeZone?: string,
): SummaryForm => ({
  kinds:
    edits.kinds ??
    state.kinds.filter(({ ticked }) => ticked).map(({ kind }) => kind),
  timeZone: edits.timeZone ?? state.timeZone ?? (browserTimeZone || 'UTC'),
})

/** Whether the tab shows anything other than what is stored. */
export const isSummaryFormDirty = (
  state: SummaryEmailState,
  edits: SummaryEdits,
  browserTimeZone?: string,
): boolean => {
  const stored = getSummaryForm(state, {}, browserTimeZone)
  const shown = getSummaryForm(state, edits, browserTimeZone)

  return (
    shown.timeZone !== stored.timeZone ||
    [...shown.kinds].sort().join() !== [...stored.kinds].sort().join()
  )
}

/** The ticked kinds with one of them ticked or unticked. */
export const toggleSummaryKind = (
  kinds: SummaryKind[],
  kind: SummaryKind,
  ticked: boolean,
): SummaryKind[] => [
  ...kinds.filter((other) => other !== kind),
  ...(ticked ? [kind] : []),
]

/**
 * Whether a kind's checkbox can be changed: a kind is ticked only where a
 * summary can be sent, so a tick always means mail will come, and one that
 * is ticked can always be unticked.
 */
export const canTickSummary = (
  state: SummaryEmailState,
  kind: SummaryKind,
): boolean => {
  const own = state.kinds.find((other) => other.kind === kind)

  // A kind its plan does not allow shows disabled, ticked or not: a tick
  // from before the plan ended stays, and comes back to life with the plan.
  if (!own || own.blockedBy !== null) {
    return false
  }

  return state.blockedBy === null || own.ticked
}

/** `UTC+5:30`, `UTC-3`, `UTC+0`: how far a zone's clock is from UTC at a moment. */
const offsetLabel = (timeZone: string, at: Date): string => {
  const { day, hour, minute } = zonedParts(at, timeZone)
  const wall = Date.parse(`${day}T00:00:00Z`) + (hour * 60 + minute) * 60_000
  const minutes = Math.round(
    (wall - Math.floor(+at / 60_000) * 60_000) / 60_000,
  )
  const size = Math.abs(minutes)
  const rest = size % 60

  return [
    'UTC',
    minutes < 0 ? '-' : '+',
    Math.floor(size / 60),
    rest ? `:${String(rest).padStart(2, '0')}` : '',
  ].join('')
}

/**
 * The time zone field's list: standard names with the offset each has at
 * the moment, by name. `chosen` zones are in it even where the browser's
 * own list leaves them out, as it may `UTC`.
 */
export const getTimeZoneOptions = (
  timeZones: readonly string[],
  at: Date,
  chosen: readonly string[] = [],
): { value: string; label: string }[] =>
  [...new Set([...timeZones, ...chosen])]
    .sort((a, b) => a.localeCompare(b))
    .map((timeZone) => ({
      value: timeZone,
      label: `${timeZone} (${offsetLabel(timeZone, at)})`,
    }))

/**
 * The browser's zone, when it is another than the field's: the tab then says
 * so and offers to use it. Nothing changes until the owner saves.
 */
export const getBrowserZoneHint = (
  fieldTimeZone: string,
  browserTimeZone?: string,
): string | null =>
  browserTimeZone && browserTimeZone !== fieldTimeZone ? browserTimeZone : null

/** One thing a status line says: a summary sent, or a period without one. */
export type SummaryStatus =
  | { what: 'sent'; at: string }
  | {
      what: 'nothing' | 'missed'
      kind: SummaryKind
      firstDay: string
      lastDay: string
    }

/**
 * What a kind's status line says: what became of the latest period, and
 * where that was no email, when the last one before it was sent.
 */
export const getSummaryStatus = ({
  kind,
  lastSentAt,
  latest,
}: SummaryKindState): SummaryStatus[] => {
  const sent: SummaryStatus[] = lastSentAt
    ? [{ what: 'sent', at: lastSentAt }]
    : []

  // One the plan held back has its reason beside the checkbox already.
  if (!latest || latest.outcome === 'sent' || latest.outcome === 'held') {
    return sent
  }

  return [
    {
      what: latest.outcome,
      kind,
      firstDay: latest.firstDay,
      lastDay: latest.lastDay,
    },
    ...sent,
  ]
}

/** A calendar day, as a moment a formatter set to UTC reads the same day from. */
const dayAt = (day: string): Date => new Date(`${day}T00:00:00Z`)

/** Fills a translation's `{{places}}`: the dashboard's `t`. */
export type SummaryWords = (
  key: string,
  values?: Record<string, string | number>,
) => string

/**
 * The days a summary of a kind covered, as its language writes them and as
 * the email does: a daily's day, a weekly's two ends, a monthly's month
 * with its year. The days are calendar days, the same in every time zone.
 */
export const getSummaryPeriodText = (
  kind: SummaryKind,
  firstDay: string,
  lastDay: string,
  language: string,
  words: SummaryWords,
): string => {
  const on = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' }).format(
      dayAt(day),
    )
  const written = { month: 'long', day: 'numeric' } as const

  if (kind === 'daily') {
    return on(firstDay, written)
  }
  if (kind === 'monthly') {
    return on(firstDay, { month: 'long', year: 'numeric' })
  }

  return words(
    firstDay.slice(0, 7) === lastDay.slice(0, 7)
      ? 'summaryEmails.period.weekInMonth'
      : 'summaryEmails.period.weekOverMonths',
    {
      first: on(firstDay, written),
      last: on(lastDay, written),
      firstDay: Number(firstDay.slice(8)),
      lastDay: Number(lastDay.slice(8)),
    },
  )
}

const KIND_KEYS = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
} as const

/**
 * A status line's words. A day is written with its month in words, as the
 * email writes it: the day a summary was sent is the owner's own, in
 * `timeZone`. A period that had no email is worded by its kind, because a
 * day, a week and a month take different words around them.
 */
export const getSummaryStatusText = (
  status: SummaryStatus,
  language: string,
  timeZone: string,
  words: SummaryWords,
): SummaryMessage => {
  if (status.what === 'sent') {
    return {
      key: 'summaryEmails.status.sent',
      values: {
        date: new Intl.DateTimeFormat(language, {
          month: 'long',
          day: 'numeric',
          timeZone,
        }).format(new Date(status.at)),
      },
    }
  }

  return {
    key: `summaryEmails.status.${status.what}${KIND_KEYS[status.kind]}`,
    values: {
      period: getSummaryPeriodText(
        status.kind,
        status.firstDay,
        status.lastDay,
        language,
        words,
      ),
    },
  }
}

/** Eight in the morning, the hour summaries leave at, as a language writes it. */
export const getSummaryLeaveTime = (language: string): string =>
  new Intl.DateTimeFormat(language, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date('2026-01-01T08:00:00Z'))

/**
 * Why no summary can be sent to the account, shown in place of the test
 * button's go-ahead; nothing when one can. `profileTab` is what the tab that
 * holds the profile's email is called.
 */
export const getSummaryBlockText = (
  { email, blockedBy }: SummaryEmailState,
  profileTab: string,
): SummaryMessage | null => {
  if (!blockedBy) {
    return null
  }

  const key = BLOCK_KEYS[blockedBy]

  if (blockedBy === 'no-email') {
    return { key, values: { tab: profileTab } }
  }
  if (blockedBy === 'email-not-confirmed') {
    return { key, values: { email: email ?? '' } }
  }

  return { key }
}

/**
 * Whether the tab offers "Send confirmation link": a wallet account's
 * profile email that is not proven its own, on a server that can send the
 * link. An account with no email is told where to add one instead.
 */
export const canConfirmSummaryEmail = ({
  email,
  emailConfirmed,
  blockedBy,
}: SummaryEmailState): boolean =>
  email !== null && !emailConfirmed && blockedBy !== 'mail-not-set-up'

/** A toast, as a model asks for one. */
type SummaryToast = {
  type: 'success' | 'info' | 'error'
  messageKey: string
  values?: Record<string, string>
}

/**
 * What to say once a test email is on its way. The demo answers as the API
 * would and sends nothing, so there it says that instead.
 */
export const getSummaryTestSent = (
  email: string | null,
  demo: boolean,
): SummaryToast =>
  demo
    ? { type: 'info', messageKey: 'summaryEmails.test.demo' }
    : {
        type: 'success',
        messageKey: 'summaryEmails.test.sent',
        values: { email: email ?? '' },
      }

/**
 * What to say when a test email did not go. Nothing where no summary can go
 * to the account: the tab reads its state again and shows why in place.
 */
export const getSummaryTestFailed = (
  failure: SummaryTestFailure,
): SummaryToast | null => {
  if (failure.kind === 'blocked') {
    return null
  }
  if (failure.kind === 'too-soon') {
    return { type: 'error', messageKey: 'summaryEmails.test.tooSoon' }
  }
  if (failure.kind === 'capped') {
    return { type: 'error', messageKey: 'summaryEmails.test.capped' }
  }
  if (failure.kind === 'server-capped') {
    return { type: 'error', messageKey: 'summaryEmails.serverCapped' }
  }
  if (failure.kind === 'refused') {
    // The mail server's refusal, by its code: whoever set the server up can
    // tell from it which setting to look at.
    return {
      type: 'error',
      messageKey: 'summaryEmails.test.refused',
      values: { reason: failure.reason },
    }
  }

  return { type: 'error', messageKey: 'summaryEmails.test.failed' }
}

/**
 * What to say once a confirmation link is on its way. The demo answers as
 * the API would and sends nothing, so it says that instead.
 */
export const getSummaryConfirmationSent = (
  email: string | null,
  demo: boolean,
): SummaryToast =>
  demo
    ? { type: 'info', messageKey: 'summaryEmails.test.demo' }
    : {
        type: 'success',
        messageKey: 'summaryEmails.confirm.sent',
        values: { email: email ?? '' },
      }

/**
 * What to say when a confirmation link did not go. Nothing where there is
 * no longer anything to confirm: the tab reads its state again and shows it.
 */
export const getSummaryConfirmationFailed = (
  failure: SummaryTestFailure,
): SummaryToast | null => {
  if (failure.kind === 'blocked') {
    return null
  }
  if (failure.kind === 'too-soon') {
    return { type: 'error', messageKey: 'summaryEmails.confirm.tooSoon' }
  }
  if (failure.kind === 'capped') {
    return { type: 'error', messageKey: 'summaryEmails.confirm.capped' }
  }
  if (failure.kind === 'address-capped') {
    return { type: 'error', messageKey: 'summaryEmails.confirm.addressCapped' }
  }
  if (failure.kind === 'server-capped') {
    return { type: 'error', messageKey: 'summaryEmails.serverCapped' }
  }
  if (failure.kind === 'refused') {
    return {
      type: 'error',
      messageKey: 'summaryEmails.test.refused',
      values: { reason: failure.reason },
    }
  }

  return { type: 'error', messageKey: 'summaryEmails.confirm.failed' }
}

/**
 * The secret of a link from a summary email, as the page it leads to finds
 * it: after the `#` of its address, where a browser keeps it to itself.
 */
export const getSummaryLinkToken = (hash: string): string =>
  hash.startsWith('#') ? hash.slice(1) : hash

/**
 * Whether the Dashboard says "Get these figures by email" under the Team
 * figures: to an owner on a server that sends email, until a summary is
 * ticked. Nothing while the tab's state is not known.
 */
export const shouldInviteToSummaries = (
  state: SummaryEmailState | null,
): boolean =>
  state !== null &&
  state.blockedBy !== 'mail-not-set-up' &&
  state.blockedBy !== 'no-project' &&
  state.kinds.every(({ ticked }) => !ticked)
