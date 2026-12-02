import { concurrency, createMutation, createQuery } from '@farfetched/core'
import { AxiosError } from 'axios'

import type {
  SummaryEmailState,
  SummaryTestFailure,
  SummaryTestRequest,
} from './types'

import { baseApi, runApi, runApiData } from '@/shared'

/** Where the account's summaries go, and what stands in the way of one. */
export const summaryEmailStateQuery = createQuery({
  handler: async (): Promise<SummaryEmailState> => {
    // The tab shows a failed read itself, with a retry.
    const state = await runApiData(
      () => baseApi.summaryEmailControllerState(),
      'in-place',
    )

    return { email: state.email ?? null, blockedBy: state.blockedBy ?? null }
  },
})

concurrency(summaryEmailStateQuery, { strategy: 'TAKE_LATEST' })

/** What the API's refusal of a test email says about why it did not go. */
export const toSummaryTestFailure = (error: unknown): SummaryTestFailure => {
  const response = error instanceof AxiosError ? error.response : undefined
  const reason = (response?.data as { reason?: unknown } | undefined)?.reason

  if (response?.status === 429) {
    return { kind: 'too-soon' }
  }
  if (response?.status === 409) {
    return { kind: 'blocked' }
  }
  if (response?.status === 502 && typeof reason === 'string') {
    return { kind: 'refused', reason }
  }

  return { kind: 'failed' }
}

/**
 * Sends yesterday's daily summary to the account at once. It fails with a
 * `SummaryTestFailure`, read from the request's error here: the API client
 * hands a failure on with its response body beside it, and a mutation passes
 * on that body alone, which no longer says how the request was answered.
 */
export const sendSummaryTestMutation = createMutation({
  handler: async (body: SummaryTestRequest): Promise<void> => {
    try {
      // The tab says what happened in its own words, whichever way it went.
      await runApi(
        () => baseApi.summaryEmailControllerSendTest({ body }),
        'in-place',
      )
    } catch (error) {
      throw toSummaryTestFailure(error)
    }
  },
})
