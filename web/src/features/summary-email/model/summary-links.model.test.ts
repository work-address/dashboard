import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios'
import { allSettled, fork } from 'effector'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  $summaryUnsubscribe,
  summaryUnsubscribeRequested,
} from './summary-links.model'

const { unsubscribe } = vi.hoisted(() => ({ unsubscribe: vi.fn() }))

// The request itself is stood in for; how its answer is read is the app's
// own code.
vi.mock('@/shared', async () => {
  const { runApi, runApiData } = await import('@/shared/lib/api')

  return {
    baseApi: { summaryEmailControllerUnsubscribe: unsubscribe },
    runApi,
    runApiData,
  }
})

/** A refusal as the API client hands it over. */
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

const follow = async (token = 'a-links-secret') => {
  const scope = fork()

  await allSettled(summaryUnsubscribeRequested, { scope, params: token })

  return scope.getState($summaryUnsubscribe)
}

beforeEach(() => {
  unsubscribe.mockReset()
})

describe('the page a summary email’s "Stop" link leads to', () => {
  it('sends the link on without the reader’s session, and says which kind is off', async () => {
    unsubscribe.mockResolvedValue({ data: { kind: 'weekly' } })

    expect(await follow()).toEqual({ status: 'off', kind: 'weekly' })
    expect(unsubscribe).toHaveBeenCalledExactlyOnceWith({
      body: { token: 'a-links-secret' },
      headers: { Authorization: '' },
    })
  })

  it('says so when the link is none the server knows', async () => {
    unsubscribe.mockResolvedValue(refusal(404, { name: 'NotFoundError' }))
    expect(await follow()).toEqual({ status: 'unknown' })

    unsubscribe.mockResolvedValue(refusal(400, { name: 'BadRequestError' }))
    expect(await follow('')).toEqual({ status: 'unknown' })
  })

  it('offers another try when the request itself failed', async () => {
    unsubscribe.mockResolvedValue(refusal(429, { message: 'RATE_LIMITED' }))
    expect(await follow()).toEqual({ status: 'failed' })

    unsubscribe.mockResolvedValue(refusal(500))
    expect(await follow()).toEqual({ status: 'failed' })
  })
})
