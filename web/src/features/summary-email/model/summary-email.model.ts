import { createEvent, sample } from 'effector'
import { createGate } from 'effector-react'

import {
  getSummaryTestFailed,
  getSummaryTestRequest,
  getSummaryTestSent,
} from './summary-email'

import {
  sendSummaryTestMutation,
  summaryEmailStateQuery,
  type SummaryTestFailure,
} from '@/entities/summary-email'
import { DEMO_MODE, showToastFx } from '@/shared'

/** Open while the Email summaries tab is on screen. */
export const SummaryEmailGate = createGate()

export const summaryEmailStateRetried = createEvent()

/**
 * "Send a test email", with the language the dashboard is showing and the
 * browser's time zone: the tab keeps neither yet.
 */
export const summaryTestRequested = createEvent<{
  language: string
  timeZone: string | undefined
}>()

export const $summaryEmailState = summaryEmailStateQuery.$data
export const $summaryEmailStateFailed = summaryEmailStateQuery.$failed
export const $summaryTestPending = sendSummaryTestMutation.$pending

sample({
  clock: [SummaryEmailGate.open, summaryEmailStateRetried],
  target: summaryEmailStateQuery.start,
})

sample({ clock: SummaryEmailGate.close, target: summaryEmailStateQuery.reset })

sample({
  clock: summaryTestRequested,
  fn: ({ language, timeZone }) => getSummaryTestRequest(language, timeZone),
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

// Whatever stopped it may be a reason the tab now has to show.
sample({
  clock: summaryTestFailed,
  target: summaryEmailStateQuery.refresh,
})
