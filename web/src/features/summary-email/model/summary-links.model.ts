import { createEvent, createStore, sample } from 'effector'

import {
  unsubscribeSummaryMutation,
  type SummaryKind,
} from '@/entities/summary-email'

/**
 * What became of following a summary email's unsubscribe link: still being
 * asked, that kind is now off, the link is none the server knows, or the
 * request itself failed and may work on another try.
 */
export type SummaryUnsubscribe =
  | { status: 'working' }
  | { status: 'off'; kind: SummaryKind }
  | { status: 'unknown' }
  | { status: 'failed' }

/** The unsubscribe page opened with this link's secret, or asks again. */
export const summaryUnsubscribeRequested = createEvent<string>()

export const $summaryUnsubscribe = createStore<SummaryUnsubscribe>({
  status: 'working',
})
  .on(summaryUnsubscribeRequested, () => ({ status: 'working' }))
  .on(unsubscribeSummaryMutation.finished.success, (_, { result }) =>
    result ? { status: 'off', kind: result } : { status: 'unknown' },
  )
  .on(unsubscribeSummaryMutation.finished.failure, () => ({
    status: 'failed',
  }))

sample({
  clock: summaryUnsubscribeRequested,
  target: unsubscribeSummaryMutation.start,
})
