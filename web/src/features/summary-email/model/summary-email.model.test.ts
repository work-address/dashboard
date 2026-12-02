import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios'
import { allSettled, fork } from 'effector'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  $summaryEmailState,
  $summaryEmailStateFailed,
  SummaryEmailGate,
  summaryEmailStateRetried,
  summaryTestRequested,
} from './summary-email.model'

const { readState, sendTest, toast, mode } = vi.hoisted(() => ({
  readState: vi.fn(),
  sendTest: vi.fn(),
  toast: vi.fn(),
  mode: { demo: false },
}))

// The requests themselves are stood in for; how a failed one is reported and
// handed on is the app's own code.
vi.mock('@/shared', async () => {
  const { createEffect } = await import('effector')
  const { runApi, runApiData } = await import('@/shared/lib/api')

  return {
    baseApi: {
      summaryEmailControllerState: readState,
      summaryEmailControllerSendTest: sendTest,
    },
    runApi,
    runApiData,
    showToastFx: createEffect(toast),
    get DEMO_MODE() {
      return mode.demo
    },
  }
})

/**
 * A refusal as the API client hands it over: the request's error, returned
 * rather than thrown, with the response's body beside it.
 */
const refusal = (status: number, data: unknown = {}) =>
  Object.assign(
    new AxiosError('Request failed', String(status), undefined, undefined, {
      status,
      data,
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
    } as AxiosResponse),
    { error: data },
  )

const READY = { email: 'ana@example.com', blockedBy: null }

/** A tab that is open and has read its state. */
const openTab = async (state: object = READY) => {
  const scope = fork()

  readState.mockResolvedValue({ data: state })
  await allSettled(SummaryEmailGate.open, { scope, params: {} })

  return scope
}

const pressTest = (scope: ReturnType<typeof fork>) =>
  allSettled(summaryTestRequested, {
    scope,
    params: { language: 'ru', timeZone: 'Asia/Tokyo' },
  })

beforeEach(() => {
  readState.mockReset()
  sendTest.mockReset().mockResolvedValue({ data: undefined })
  toast.mockReset()
  mode.demo = false
})

describe('the Email summaries tab', () => {
  it('reads where summaries go when it opens, and again on a retry', async () => {
    const scope = fork()

    readState.mockResolvedValueOnce(refusal(500))
    await allSettled(SummaryEmailGate.open, { scope, params: {} })

    expect(scope.getState($summaryEmailStateFailed)).toBe(true)
    // The tab shows the failure itself: nothing is toasted over it.
    expect(toast).not.toHaveBeenCalled()

    readState.mockResolvedValueOnce({
      data: { email: 'ana@example.com', blockedBy: 'no-project' },
    })
    await allSettled(summaryEmailStateRetried, { scope })

    expect(scope.getState($summaryEmailStateFailed)).toBe(false)
    expect(scope.getState($summaryEmailState)).toEqual({
      email: 'ana@example.com',
      blockedBy: 'no-project',
    })
  })

  it('sends the test in the dashboard’s language and says where it went', async () => {
    const scope = await openTab()

    await pressTest(scope)

    expect(sendTest).toHaveBeenCalledWith({
      body: { language: 'ru', timeZone: 'Asia/Tokyo' },
    })
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'success',
      messageKey: 'summaryEmails.test.sent',
      values: { email: 'ana@example.com' },
    })
  })

  it('says the demo sends no email', async () => {
    mode.demo = true
    const scope = await openTab()

    await pressTest(scope)

    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'info',
      messageKey: 'summaryEmails.test.demo',
    })
  })

  it('says to wait when a test went out in the last minute', async () => {
    const scope = await openTab()

    sendTest.mockResolvedValue(
      refusal(429, { name: 'HttpError', message: 'RATE_LIMITED' }),
    )
    await pressTest(scope)

    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'error',
      messageKey: 'summaryEmails.test.tooSoon',
    })
  })

  it('names the mail server’s refusal by its code', async () => {
    const scope = await openTab()

    sendTest.mockResolvedValue(
      refusal(502, {
        name: 'MailFailedException',
        message: 'The mail server did not accept the email',
        reason: 'EAUTH',
      }),
    )
    await pressTest(scope)

    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'error',
      messageKey: 'summaryEmails.test.refused',
      values: { reason: 'EAUTH' },
    })
  })

  it('shows why in place when no summary can go to the account any more', async () => {
    const scope = await openTab()

    sendTest.mockResolvedValue(
      refusal(409, {
        name: 'SummaryEmailUnavailableException',
        reason: 'no-project',
      }),
    )
    readState.mockResolvedValue({
      data: { email: 'ana@example.com', blockedBy: 'no-project' },
    })
    await pressTest(scope)

    expect(toast).not.toHaveBeenCalled()
    expect(scope.getState($summaryEmailState)).toEqual({
      email: 'ana@example.com',
      blockedBy: 'no-project',
    })
  })

  it('says a test was not sent when anything else goes wrong', async () => {
    const scope = await openTab()

    sendTest.mockResolvedValue(refusal(500, { name: 'InternalServerError' }))
    await pressTest(scope)

    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'error',
      messageKey: 'summaryEmails.test.failed',
    })
  })
})
