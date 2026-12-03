import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios'
import { describe, expect, it } from 'vitest'

import {
  isUnknownSummaryLink,
  toSummaryTestFailure,
} from './summary-email.queries'

/** A refusal as the API answers it. */
const refusal = (status: number, data: unknown = {}) =>
  new AxiosError('Request failed', String(status), undefined, undefined, {
    status,
    data,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  } as AxiosResponse)

describe('why a test email did not go', () => {
  it('reads a second one inside the minute as too soon', () => {
    expect(
      toSummaryTestFailure(
        refusal(429, { name: 'HttpError', message: 'RATE_LIMITED' }),
      ),
    ).toEqual({ kind: 'too-soon' })
    expect(
      toSummaryTestFailure(
        refusal(429, {
          name: 'SummaryTestLimitedException',
          reason: 'too-soon',
        }),
      ),
    ).toEqual({ kind: 'too-soon' })
  })

  it('reads the sixth in 24 hours as capped', () => {
    expect(
      toSummaryTestFailure(
        refusal(429, {
          name: 'SummaryTestLimitedException',
          reason: 'daily-cap',
        }),
      ),
    ).toEqual({ kind: 'capped' })
  })

  it('reads the mailbox’s and the server’s own limits apart', () => {
    expect(
      toSummaryTestFailure(refusal(429, { reason: 'address-cap' })),
    ).toEqual({ kind: 'address-capped' })
    expect(
      toSummaryTestFailure(refusal(429, { reason: 'server-cap' })),
    ).toEqual({ kind: 'server-capped' })
  })

  it('reads an account no summary can go to as blocked', () => {
    expect(
      toSummaryTestFailure(
        refusal(409, {
          name: 'SummaryEmailUnavailableException',
          reason: 'no-project',
        }),
      ),
    ).toEqual({ kind: 'blocked' })
  })

  it('keeps the mail server’s code for a refusal', () => {
    expect(
      toSummaryTestFailure(
        refusal(502, { name: 'MailFailedException', reason: 'EAUTH' }),
      ),
    ).toEqual({ kind: 'refused', reason: 'EAUTH' })
    // A gateway's own 502 carries no code of ours.
    expect(toSummaryTestFailure(refusal(502, '<html>'))).toEqual({
      kind: 'failed',
    })
  })

  it('reads anything else as not sent', () => {
    expect(toSummaryTestFailure(refusal(500))).toEqual({ kind: 'failed' })
    expect(toSummaryTestFailure(new Error('Network Error'))).toEqual({
      kind: 'failed',
    })
    expect(toSummaryTestFailure(null)).toEqual({ kind: 'failed' })
  })
})

describe('a link from a summary email', () => {
  it('is unknown when the API knows no such link, or reads none in it', () => {
    expect(isUnknownSummaryLink(refusal(404))).toBe(true)
    expect(isUnknownSummaryLink(refusal(400))).toBe(true)
  })

  it('may work on another try when the request itself failed', () => {
    expect(isUnknownSummaryLink(refusal(429))).toBe(false)
    expect(isUnknownSummaryLink(refusal(500))).toBe(false)
    expect(isUnknownSummaryLink(new Error('Network Error'))).toBe(false)
  })
})
