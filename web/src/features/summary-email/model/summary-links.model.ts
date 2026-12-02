import { createEvent, createStore, sample } from 'effector'

import {
  confirmSummaryEmailMutation,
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

/**
 * What became of a confirmation link on its page: waiting for the button,
 * being asked, the address is now confirmed, the link no longer works, or
 * the request itself failed and may work on another try.
 */
export type SummaryConfirm =
  | 'ready'
  | 'working'
  | 'confirmed'
  | 'unknown'
  | 'failed'

/** "Confirm this address", pressed on the page of this link's secret. */
export const summaryConfirmRequested = createEvent<string>()

export const $summaryConfirm = createStore<SummaryConfirm>('ready')
  .on(summaryConfirmRequested, () => 'working')
  .on(confirmSummaryEmailMutation.finished.success, (_, { result }) =>
    result ? 'confirmed' : 'unknown',
  )
  .on(confirmSummaryEmailMutation.finished.failure, () => 'failed')

sample({
  clock: summaryConfirmRequested,
  target: confirmSummaryEmailMutation.start,
})
