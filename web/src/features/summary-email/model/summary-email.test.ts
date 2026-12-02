import { describe, expect, it } from 'vitest'

import {
  getSummaryBlockText,
  getSummaryTestFailed,
  getSummaryTestRequest,
  getSummaryTestSent,
} from './summary-email'

describe('what "Send a test email" asks for', () => {
  it('names the language the dashboard is showing, as one of its five', () => {
    const language = (shown: string) =>
      getSummaryTestRequest(shown, 'Europe/Lisbon').language

    expect(language('en')).toBe('en')
    expect(language('ru')).toBe('ru')
    expect(language('zh-CN')).toBe('zh')
    expect(language('es-MX')).toBe('es')
    expect(language('JA')).toBe('ja')
    // A language the dashboard has no words for is read in English.
    expect(language('pt-BR')).toBe('en')
    expect(language('')).toBe('en')
  })

  it('names the browser’s time zone, whose yesterday the test covers', () => {
    expect(getSummaryTestRequest('en', 'Asia/Tokyo')).toEqual({
      language: 'en',
      timeZone: 'Asia/Tokyo',
    })
    // A browser that names none is read in UTC.
    expect(getSummaryTestRequest('en').timeZone).toBe('UTC')
    expect(getSummaryTestRequest('en', '').timeZone).toBe('UTC')
  })
})

describe('what the tab says about a test email', () => {
  it('says where it went, and in the demo that none was sent', () => {
    expect(getSummaryTestSent('ana@example.com', false)).toEqual({
      type: 'success',
      messageKey: 'summaryEmails.test.sent',
      values: { email: 'ana@example.com' },
    })
    expect(getSummaryTestSent('ana@example.com', true)).toEqual({
      type: 'info',
      messageKey: 'summaryEmails.test.demo',
    })
  })

  it('says to wait when one was sent in the last minute', () => {
    expect(getSummaryTestFailed({ kind: 'too-soon' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.test.tooSoon',
    })
  })

  it('names the mail server’s refusal by its code, for whoever set it up', () => {
    expect(getSummaryTestFailed({ kind: 'refused', reason: 'EAUTH' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.test.refused',
      values: { reason: 'EAUTH' },
    })
  })

  it('says nothing more when no summary can go: the tab shows why in place', () => {
    expect(getSummaryTestFailed({ kind: 'blocked' })).toBeNull()
  })

  it('says it was not sent for anything else', () => {
    expect(getSummaryTestFailed({ kind: 'failed' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.test.failed',
    })
  })
})

describe('why no summary can be sent', () => {
  const told = (
    blockedBy: Parameters<typeof getSummaryBlockText>[0]['blockedBy'],
    email: string | null = 'ana@example.com',
  ) => getSummaryBlockText({ email, blockedBy }, 'Public profile')

  it('has nothing to say when one can', () => {
    expect(told(null)).toBeNull()
  })

  it('names the reason, with the address or the tab it is about', () => {
    expect(told('mail-not-set-up')).toEqual({
      key: 'summaryEmails.blocked.mailNotSetUp',
    })
    expect(told('no-project')).toEqual({
      key: 'summaryEmails.blocked.noProject',
    })
    expect(told('no-email', null)).toEqual({
      key: 'summaryEmails.blocked.noEmail',
      values: { tab: 'Public profile' },
    })
    expect(told('email-not-confirmed')).toEqual({
      key: 'summaryEmails.blocked.emailNotConfirmed',
      values: { email: 'ana@example.com' },
    })
  })
})
