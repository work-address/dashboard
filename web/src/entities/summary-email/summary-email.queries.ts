import { concurrency, createMutation, createQuery } from '@farfetched/core'
import { AxiosError } from 'axios'

import type {
  SummaryEmailState,
  SummaryKind,
  SummaryLanguage,
  SummarySettings,
  SummaryTestFailure,
  SummaryTestRequest,
} from './types'
import type { SummaryEmailStateDto } from '@/shared/api/generated'

import { baseApi, runApi, runApiData } from '@/shared'

/** The API's answer with every field in place. */
const toSummaryEmailState = (
  state: SummaryEmailStateDto,
): SummaryEmailState => ({
  email: state.email ?? null,
  emailConfirmed: state.emailConfirmed,
  blockedBy: state.blockedBy ?? null,
  timeZone: state.timeZone ?? null,
  kinds: state.kinds.map((kind) => ({
    kind: kind.kind,
    ticked: kind.ticked,
    blockedBy: kind.blockedBy ?? null,
    lastSentAt: kind.lastSentAt ?? null,
    latest: kind.latest ?? null,
  })),
})

/** Where the account's summaries go, and what stands in the way of one. */
export const summaryEmailStateQuery = createQuery({
  handler: async (): Promise<SummaryEmailState> => {
    // The tab shows a failed read itself, with a retry.
    const state = await runApiData(
      () => baseApi.summaryEmailControllerState(),
      'in-place',
    )

    return toSummaryEmailState(state)
  },
})

concurrency(summaryEmailStateQuery, { strategy: 'TAKE_LATEST' })

/** What the API's refusal of a test email says about why it did not go. */
export const toSummaryTestFailure = (error: unknown): SummaryTestFailure => {
  const response = error instanceof AxiosError ? error.response : undefined
  const reason = (response?.data as { reason?: unknown } | undefined)?.reason

  if (response?.status === 429) {
    if (reason === 'daily-cap') {
      return { kind: 'capped' }
    }
    if (reason === 'address-cap') {
      return { kind: 'address-capped' }
    }
    if (reason === 'server-cap') {
      return { kind: 'server-capped' }
    }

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

/** Saves the tab; answers what it now shows. */
export const saveSummaryEmailsMutation = createMutation({
  handler: async (body: SummarySettings): Promise<SummaryEmailState> =>
    toSummaryEmailState(
      // The tab says in its own words that it was not saved.
      await runApiData(
        () => baseApi.summaryEmailControllerSave({ body }),
        'in-place',
      ),
    ),
})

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

/**
 * Whether the API said a link is none it knows: one that is not a summary
 * email's link at all, or whose account is gone.
 */
export const isUnknownSummaryLink = (error: unknown): boolean =>
  error instanceof AxiosError &&
  (error.response?.status === 404 || error.response?.status === 400)

/**
 * Follows a summary email's unsubscribe link: switches off the one kind it
 * names, for the account it names. Answers that kind, or null for a link
 * the API does not know. Sent without the reader's session, which the route
 * never reads: whoever has the email has the link.
 */
export const unsubscribeSummaryMutation = createMutation({
  handler: async (token: string): Promise<SummaryKind | null> => {
    try {
      // The page says what happened in its own words.
      const { kind } = await runApiData(
        () =>
          baseApi.summaryEmailControllerUnsubscribe({
            body: { token },
            headers: { Authorization: '' },
          }),
        'in-place',
      )

      return kind
    } catch (error) {
      if (isUnknownSummaryLink(error)) {
        return null
      }

      throw error
    }
  },
})

/**
 * Sends the account the link that confirms its profile email, written in
 * the language the dashboard is showing. It fails as a test email does,
 * with a `SummaryTestFailure` read from the request's error here.
 */
export const sendSummaryConfirmationMutation = createMutation({
  handler: async (language: SummaryLanguage): Promise<void> => {
    try {
      // The tab says what happened in its own words, whichever way it went.
      await runApi(
        () =>
          baseApi.summaryEmailControllerSendConfirmation({
            body: { language },
          }),
        'in-place',
      )
    } catch (error) {
      throw toSummaryTestFailure(error)
    }
  },
})

/**
 * Follows a confirmation link once its page's button is pressed. Answers
 * whether the address is now confirmed: false for a link the API does not
 * know, which is also one that was used, is a day old, or was sent to an
 * address the profile no longer holds. Sent without the reader's session.
 */
export const confirmSummaryEmailMutation = createMutation({
  handler: async (token: string): Promise<boolean> => {
    try {
      await runApi(
        () =>
          baseApi.summaryEmailControllerConfirm({
            body: { token },
            headers: { Authorization: '' },
          }),
        'in-place',
      )

      return true
    } catch (error) {
      if (isUnknownSummaryLink(error)) {
        return false
      }

      throw error
    }
  },
})
