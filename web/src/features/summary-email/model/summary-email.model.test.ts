import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios'
import { allSettled, fork } from 'effector'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  $summaryEdits,
  $summaryEmailState,
  $summaryEmailStateFailed,
  summaryEditsDiscarded,
  summaryConfirmationRequested,
  SummaryEmailGate,
  summaryEmailStateRetried,
  summaryKindToggled,
  summarySaveRequested,
  summaryTestRequested,
  summaryTimeZoneChanged,
} from './summary-email.model'

const { readState, sendTest, sendLink, save, toast, mode } = vi.hoisted(() => ({
  readState: vi.fn(),
  sendTest: vi.fn(),
  sendLink: vi.fn(),
  save: vi.fn(),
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
      summaryEmailControllerSendConfirmation: sendLink,
      summaryEmailControllerSave: save,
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

const READY = {
  email: 'ana@example.com',
  emailConfirmed: true,
  blockedBy: null,
  timeZone: null,
  kinds: [
    {
      kind: 'daily',
      ticked: false,
      blockedBy: null,
      lastSentAt: null,
      latest: null,
    },
  ],
}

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
    params: { language: 'ru', browserTimeZone: 'Asia/Tokyo' },
  })

beforeEach(() => {
  readState.mockReset()
  sendTest.mockReset().mockResolvedValue({ data: undefined })
  save.mockReset()
  sendLink.mockReset().mockResolvedValue({ data: undefined })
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
      data: { ...READY, blockedBy: 'no-project' },
    })
    await allSettled(summaryEmailStateRetried, { scope })

    expect(scope.getState($summaryEmailStateFailed)).toBe(false)
    expect(scope.getState($summaryEmailState)).toEqual({
      ...READY,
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
      data: { ...READY, blockedBy: 'no-project' },
    })
    await pressTest(scope)

    expect(toast).not.toHaveBeenCalled()
    expect(scope.getState($summaryEmailState)).toEqual({
      ...READY,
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

  it('says so at five test emails in 24 hours', async () => {
    const scope = await openTab()

    sendTest.mockResolvedValue(
      refusal(429, {
        name: 'SummaryTestLimitedException',
        reason: 'daily-cap',
      }),
    )
    await pressTest(scope)

    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'error',
      messageKey: 'summaryEmails.test.capped',
    })
  })
})

describe('saving the tab', () => {
  const TICKED = {
    ...READY,
    timeZone: 'Asia/Tokyo',
    kinds: [{ ...READY.kinds[0], ticked: true }],
  }

  const saveTab = (scope: ReturnType<typeof fork>) =>
    allSettled(summarySaveRequested, {
      scope,
      params: { language: 'ja', browserTimeZone: 'Asia/Tokyo' },
    })

  it('keeps what the owner changes until it is saved or dropped', async () => {
    const scope = await openTab()

    await allSettled(summaryKindToggled, {
      scope,
      params: { kind: 'daily', ticked: true },
    })
    await allSettled(summaryTimeZoneChanged, {
      scope,
      params: 'Europe/Lisbon',
    })
    expect(scope.getState($summaryEdits)).toEqual({
      kinds: ['daily'],
      timeZone: 'Europe/Lisbon',
    })

    await allSettled(summaryEditsDiscarded, { scope })
    expect(scope.getState($summaryEdits)).toEqual({})
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the ticks, the zone the field shows and the dashboard’s language', async () => {
    const scope = await openTab()

    save.mockResolvedValue({ data: TICKED })
    await allSettled(summaryKindToggled, {
      scope,
      params: { kind: 'daily', ticked: true },
    })
    await saveTab(scope)

    // The zone was never touched: the browser's goes with the first save.
    expect(save).toHaveBeenCalledExactlyOnceWith({
      body: { kinds: ['daily'], timeZone: 'Asia/Tokyo', language: 'ja' },
    })
    expect(scope.getState($summaryEmailState)).toEqual(TICKED)
    expect(scope.getState($summaryEdits)).toEqual({})
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'success',
      messageKey: 'summaryEmails.saved',
    })
  })

  it('keeps the changes and says so when the save fails', async () => {
    const scope = await openTab()

    save.mockResolvedValue(
      refusal(409, {
        name: 'SummaryEmailUnavailableException',
        reason: 'no-project',
      }),
    )
    readState.mockResolvedValue({ data: { ...READY, blockedBy: 'no-project' } })
    await allSettled(summaryKindToggled, {
      scope,
      params: { kind: 'daily', ticked: true },
    })
    await saveTab(scope)

    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'error',
      messageKey: 'summaryEmails.saveFailed',
    })
    expect(scope.getState($summaryEdits)).toEqual({ kinds: ['daily'] })
    // What stopped it may be a reason the tab now has to show.
    expect(scope.getState($summaryEmailState)).toMatchObject({
      blockedBy: 'no-project',
    })
  })

  it('sends the test about the zone the field shows', async () => {
    const scope = await openTab()

    await allSettled(summaryTimeZoneChanged, {
      scope,
      params: 'Europe/Lisbon',
    })
    await allSettled(summaryTestRequested, {
      scope,
      params: { language: 'en', browserTimeZone: 'Asia/Tokyo' },
    })

    expect(sendTest).toHaveBeenCalledWith({
      body: { language: 'en', timeZone: 'Europe/Lisbon' },
    })
  })
})

describe('"Send confirmation link"', () => {
  const UNCONFIRMED = {
    ...READY,
    emailConfirmed: false,
    blockedBy: 'email-not-confirmed',
  }

  const press = (scope: ReturnType<typeof fork>, language = 'ru-RU') =>
    allSettled(summaryConfirmationRequested, { scope, params: language })

  it('asks for the link in the dashboard’s language and says where it went', async () => {
    readState.mockResolvedValue({ data: UNCONFIRMED })

    const scope = await openTab()

    await press(scope)

    expect(sendLink).toHaveBeenCalledExactlyOnceWith({
      body: { language: 'ru' },
    })
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      type: 'success',
      messageKey: 'summaryEmails.confirm.sent',
      values: { email: 'ana@example.com' },
    })
  })

  it('says to wait at one a minute and at five a day', async () => {
    readState.mockResolvedValue({ data: UNCONFIRMED })

    const scope = await openTab()

    sendLink.mockResolvedValue(
      refusal(429, {
        name: 'SummaryConfirmLimitedException',
        reason: 'too-soon',
      }),
    )
    await press(scope)
    expect(toast).toHaveBeenLastCalledWith({
      type: 'error',
      messageKey: 'summaryEmails.confirm.tooSoon',
    })

    sendLink.mockResolvedValue(
      refusal(429, {
        name: 'SummaryConfirmLimitedException',
        reason: 'daily-cap',
      }),
    )
    await press(scope)
    expect(toast).toHaveBeenLastCalledWith({
      type: 'error',
      messageKey: 'summaryEmails.confirm.capped',
    })
  })

  it('reads the tab again when there was nothing left to confirm', async () => {
    readState.mockResolvedValue({ data: UNCONFIRMED })

    const scope = await openTab()

    sendLink.mockResolvedValue(refusal(409, { name: 'HttpError' }))
    readState.mockResolvedValue({ data: READY })
    await press(scope)

    expect(toast).not.toHaveBeenCalled()
    expect(scope.getState($summaryEmailState)).toMatchObject({
      emailConfirmed: true,
      blockedBy: null,
    })
  })
})
