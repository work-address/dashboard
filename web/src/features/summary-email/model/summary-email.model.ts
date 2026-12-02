import { createEvent, createStore, sample } from 'effector'
import { createGate } from 'effector-react'

import {
  getSummaryConfirmationFailed,
  getSummaryConfirmationSent,
  getSummaryForm,
  getSummaryTestFailed,
  getSummaryTestRequest,
  getSummaryTestSent,
  toggleSummaryKind,
  toSummaryLanguage,
  type SummaryEdits,
} from './summary-email'

import {
  saveSummaryEmailsMutation,
  sendSummaryConfirmationMutation,
  sendSummaryTestMutation,
  summaryEmailStateQuery,
  type SummaryEmailState,
  type SummaryKind,
  type SummaryTestFailure,
} from '@/entities/summary-email'
import { DEMO_MODE, showToastFx } from '@/shared'

/** Open while Settings, and so the Email summaries tab, is on screen. */
export const SummaryEmailGate = createGate()

export const summaryEmailStateRetried = createEvent()

export const summaryKindToggled = createEvent<{
  kind: SummaryKind
  ticked: boolean
}>()
export const summaryTimeZoneChanged = createEvent<string>()
/** "Cancel": the tab goes back to what is stored. */
export const summaryEditsDiscarded = createEvent()

/** What the dashboard is showing when the owner presses a button. */
type Pressed = {
  language: string
  /** The browser's own time zone, which fills the field until one is saved. */
  browserTimeZone?: string
}

/** "Save changes", for the tab's part of the page. */
export const summarySaveRequested = createEvent<Pressed>()
/** "Send a test email". */
export const summaryTestRequested = createEvent<Pressed>()
/** "Send confirmation link", in the language the dashboard is showing. */
export const summaryConfirmationRequested = createEvent<string>()

/**
 * What the tab was last told: by its read, and by a save, which answers
 * what it now shows.
 */
export const $summaryEmailState = createStore<SummaryEmailState | null>(null)
  .on(summaryEmailStateQuery.finished.success, (_, { result }) => result)
  .on(saveSummaryEmailsMutation.finished.success, (_, { result }) => result)
  .reset(SummaryEmailGate.close)

export const $summaryEmailStateFailed = summaryEmailStateQuery.$failed
export const $summaryTestPending = sendSummaryTestMutation.$pending
export const $summaryConfirmationPending =
  sendSummaryConfirmationMutation.$pending
export const $summarySaving = saveSummaryEmailsMutation.$pending

/** What the owner has changed and not yet saved. */
export const $summaryEdits = createStore<SummaryEdits>({})
  .on(summaryTimeZoneChanged, (edits, timeZone) => ({ ...edits, timeZone }))
  .reset(
    summaryEditsDiscarded,
    saveSummaryEmailsMutation.finished.success,
    SummaryEmailGate.close,
  )

sample({
  clock: summaryKindToggled,
  source: { state: $summaryEmailState, edits: $summaryEdits },
  filter: ({ state }) => state !== null,
  fn: ({ state, edits }, { kind, ticked }) => ({
    ...edits,
    kinds: toggleSummaryKind(
      getSummaryForm(state as SummaryEmailState, edits).kinds,
      kind,
      ticked,
    ),
  }),
  target: $summaryEdits,
})

sample({
  clock: [SummaryEmailGate.open, summaryEmailStateRetried],
  target: summaryEmailStateQuery.start,
})

sample({ clock: SummaryEmailGate.close, target: summaryEmailStateQuery.reset })

sample({
  clock: summarySaveRequested,
  source: { state: $summaryEmailState, edits: $summaryEdits },
  filter: ({ state }) => state !== null,
  fn: ({ state, edits }, { language, browserTimeZone }) => ({
    ...getSummaryForm(state as SummaryEmailState, edits, browserTimeZone),
    language: toSummaryLanguage(language),
  }),
  target: saveSummaryEmailsMutation.start,
})

sample({
  clock: saveSummaryEmailsMutation.finished.success,
  fn: () => ({ type: 'success' as const, messageKey: 'summaryEmails.saved' }),
  target: showToastFx,
})

sample({
  clock: saveSummaryEmailsMutation.finished.failure,
  fn: () => ({
    type: 'error' as const,
    messageKey: 'summaryEmails.saveFailed',
  }),
  target: showToastFx,
})

sample({
  clock: summaryTestRequested,
  source: { state: $summaryEmailState, edits: $summaryEdits },
  filter: ({ state }) => state !== null,
  fn: ({ state, edits }, { language, browserTimeZone }) =>
    getSummaryTestRequest(
      language,
      getSummaryForm(state as SummaryEmailState, edits, browserTimeZone)
        .timeZone,
    ),
  target: sendSummaryTestMutation.start,
})

sample({
  clock: sendSummaryTestMutation.finished.success,
  source: $summaryEmailState,
  fn: (state) => getSummaryTestSent(state?.email ?? null, DEMO_MODE),
  target: showToastFx,
})

/** How the last test did not go, as the entity read it from the request. */
const summaryTestFailed = sendSummaryTestMutation.finished.failure.map(
  ({ error }) => error as SummaryTestFailure,
)

sample({
  clock: summaryTestFailed.map(getSummaryTestFailed),
  filter: Boolean,
  target: showToastFx,
})

sample({
  clock: summaryConfirmationRequested,
  fn: toSummaryLanguage,
  target: sendSummaryConfirmationMutation.start,
})

sample({
  clock: sendSummaryConfirmationMutation.finished.success,
  source: $summaryEmailState,
  fn: (state) => getSummaryConfirmationSent(state?.email ?? null, DEMO_MODE),
  target: showToastFx,
})

/** How the last confirmation link did not go, as the entity read it. */
const summaryConfirmationFailed =
  sendSummaryConfirmationMutation.finished.failure.map(
    ({ error }) => error as SummaryTestFailure,
  )

sample({
  clock: summaryConfirmationFailed.map(getSummaryConfirmationFailed),
  filter: Boolean,
  target: showToastFx,
})

// Whatever stopped a test, a link or a save may be a reason the tab now has
// to show.
sample({
  clock: [
    summaryTestFailed,
    summaryConfirmationFailed,
    saveSummaryEmailsMutation.finished.failure,
  ],
  target: summaryEmailStateQuery.refresh,
})
