import { describe, expect, it } from 'vitest'

import {
  canTickSummary,
  getBrowserZoneHint,
  getSummaryBlockText,
  getSummaryForm,
  getSummaryLeaveTime,
  getSummaryStatus,
  getSummaryStatusText,
  getSummaryTestFailed,
  getSummaryTestRequest,
  getSummaryTestSent,
  getTimeZoneOptions,
  isSummaryFormDirty,
  toggleSummaryKind,
} from './summary-email'

import type { SummaryEmailState } from '@/entities/summary-email'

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

  it('says so at five in 24 hours', () => {
    expect(getSummaryTestFailed({ kind: 'capped' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.test.capped',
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
  ) => getSummaryBlockText(tab({ email, blockedBy }), 'Public profile')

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

const tab = (fields: Partial<SummaryEmailState> = {}): SummaryEmailState => ({
  email: 'ana@example.com',
  blockedBy: null,
  timeZone: null,
  kinds: [{ kind: 'daily', ticked: false, lastSentAt: null, latest: null }],
  ...fields,
})

const ticked = (fields: Partial<SummaryEmailState> = {}) =>
  tab({
    timeZone: 'Europe/Lisbon',
    kinds: [{ kind: 'daily', ticked: true, lastSentAt: null, latest: null }],
    ...fields,
  })

describe('what the tab shows and saves', () => {
  it('fills the time zone with the browser’s until one is saved', () => {
    expect(getSummaryForm(tab(), {}, 'Asia/Tokyo')).toEqual({
      kinds: [],
      timeZone: 'Asia/Tokyo',
    })
    // A browser that names none is read in UTC.
    expect(getSummaryForm(tab(), {}).timeZone).toBe('UTC')
    // After that only the owner changes it.
    expect(getSummaryForm(ticked(), {}, 'Asia/Tokyo')).toEqual({
      kinds: ['daily'],
      timeZone: 'Europe/Lisbon',
    })
  })

  it('shows what the owner changed over what is stored', () => {
    expect(
      getSummaryForm(ticked(), { kinds: [], timeZone: 'Asia/Tokyo' }, 'UTC'),
    ).toEqual({ kinds: [], timeZone: 'Asia/Tokyo' })
  })

  it('has something to save only once it differs from what is stored', () => {
    const dirty = (
      state: SummaryEmailState,
      edits: Parameters<typeof isSummaryFormDirty>[1],
    ) => isSummaryFormDirty(state, edits, 'Asia/Tokyo')

    expect(dirty(tab(), {})).toBe(false)
    // The browser's zone, shown before any is saved, is not a change.
    expect(dirty(tab(), { timeZone: 'Asia/Tokyo' })).toBe(false)
    expect(dirty(tab(), { timeZone: 'Europe/Lisbon' })).toBe(true)
    expect(dirty(tab(), { kinds: ['daily'] })).toBe(true)
    // Ticked and unticked again is as it was.
    expect(dirty(tab(), { kinds: [] })).toBe(false)
    expect(dirty(ticked(), { kinds: ['daily'] })).toBe(false)
    expect(dirty(ticked(), { kinds: [] })).toBe(true)
    expect(dirty(ticked(), { timeZone: 'Europe/Lisbon' })).toBe(false)
    expect(dirty(ticked(), { timeZone: 'Asia/Tokyo' })).toBe(true)
  })

  it('ticks and unticks one kind at a time', () => {
    expect(toggleSummaryKind([], 'daily', true)).toEqual(['daily'])
    expect(toggleSummaryKind(['daily'], 'daily', true)).toEqual(['daily'])
    expect(toggleSummaryKind(['daily'], 'daily', false)).toEqual([])
  })

  it('lets a kind be ticked only where a summary can be sent', () => {
    expect(canTickSummary(tab(), 'daily')).toBe(true)
    expect(canTickSummary(tab({ blockedBy: 'no-project' }), 'daily')).toBe(
      false,
    )
    // One that is ticked can always be unticked.
    expect(canTickSummary(ticked({ blockedBy: 'no-project' }), 'daily')).toBe(
      true,
    )
  })
})

describe('the time zone field', () => {
  const december = new Date('2026-12-02T12:00:00Z')

  it('lists zones by name with their offset today', () => {
    expect(
      getTimeZoneOptions(
        ['Europe/Lisbon', 'Asia/Kolkata', 'America/St_Johns', 'Asia/Tokyo'],
        december,
      ),
    ).toEqual([
      { value: 'America/St_Johns', label: 'America/St_Johns (UTC-3:30)' },
      { value: 'Asia/Kolkata', label: 'Asia/Kolkata (UTC+5:30)' },
      { value: 'Asia/Tokyo', label: 'Asia/Tokyo (UTC+9)' },
      { value: 'Europe/Lisbon', label: 'Europe/Lisbon (UTC+0)' },
    ])
    // The offset is the day's own: Lisbon is an hour ahead in July.
    expect(
      getTimeZoneOptions(['Europe/Lisbon'], new Date('2026-07-01T12:00:00Z')),
    ).toEqual([{ value: 'Europe/Lisbon', label: 'Europe/Lisbon (UTC+1)' }])
  })

  it('always holds the zone that is chosen', () => {
    expect(
      getTimeZoneOptions(['Europe/Lisbon'], december, [
        'UTC',
        'Europe/Lisbon',
      ]).map((option) => option.value),
    ).toEqual(['Europe/Lisbon', 'UTC'])
  })

  it('says when the browser is on another zone than the field', () => {
    expect(getBrowserZoneHint('Europe/Lisbon', 'Asia/Tokyo')).toBe('Asia/Tokyo')
    expect(getBrowserZoneHint('Asia/Tokyo', 'Asia/Tokyo')).toBeNull()
    expect(getBrowserZoneHint('Asia/Tokyo')).toBeNull()
  })
})

describe('the status lines', () => {
  const daily = (
    fields: Partial<SummaryEmailState['kinds'][number]>,
  ): SummaryEmailState['kinds'][number] => ({
    kind: 'daily',
    ticked: true,
    lastSentAt: null,
    latest: null,
    ...fields,
  })
  const latest = (outcome: 'sent' | 'nothing' | 'missed') => ({
    firstDay: '2026-12-01',
    lastDay: '2026-12-01',
    outcome,
  })

  it('say nothing before a summary was ever due', () => {
    expect(getSummaryStatus(daily({}))).toEqual([])
  })

  it('say when the last one was sent', () => {
    expect(
      getSummaryStatus(
        daily({
          lastSentAt: '2026-12-02T08:00:00.000Z',
          latest: latest('sent'),
        }),
      ),
    ).toEqual([{ what: 'sent', at: '2026-12-02T08:00:00.000Z' }])
  })

  it('say that a period with nothing tracked sent nothing, and what went before', () => {
    expect(getSummaryStatus(daily({ latest: latest('nothing') }))).toEqual([
      { what: 'nothing', firstDay: '2026-12-01', lastDay: '2026-12-01' },
    ])
    expect(
      getSummaryStatus(
        daily({
          lastSentAt: '2026-11-30T08:00:00.000Z',
          latest: latest('nothing'),
        }),
      ),
    ).toEqual([
      { what: 'nothing', firstDay: '2026-12-01', lastDay: '2026-12-01' },
      { what: 'sent', at: '2026-11-30T08:00:00.000Z' },
    ])
  })

  it('say that a summary was not delivered', () => {
    expect(getSummaryStatus(daily({ latest: latest('missed') }))).toEqual([
      { what: 'missed', firstDay: '2026-12-01', lastDay: '2026-12-01' },
    ])
  })
})

describe('the status lines’ words', () => {
  it('name the day a summary was sent, on the owner’s calendar', () => {
    expect(
      getSummaryStatusText(
        { what: 'sent', at: '2026-12-02T08:00:00.000Z' },
        'en',
        'Europe/Lisbon',
      ),
    ).toEqual({
      key: 'summaryEmails.status.sent',
      values: { date: 'December 2' },
    })
    // Half past eleven at night in UTC is already the 3rd in Tokyo.
    expect(
      getSummaryStatusText(
        { what: 'sent', at: '2026-12-02T23:30:00.000Z' },
        'en',
        'Asia/Tokyo',
      ).values,
    ).toEqual({ date: 'December 3' })
  })

  it('name the period that had no email, whatever zone the reader is in', () => {
    expect(
      getSummaryStatusText(
        { what: 'nothing', firstDay: '2026-12-01', lastDay: '2026-12-01' },
        'en',
        'America/Los_Angeles',
      ),
    ).toEqual({
      key: 'summaryEmails.status.nothing',
      values: { period: 'December 1' },
    })
    expect(
      getSummaryStatusText(
        { what: 'missed', firstDay: '2026-12-01', lastDay: '2026-12-01' },
        'en',
        'Asia/Tokyo',
      ),
    ).toEqual({
      key: 'summaryEmails.status.missed',
      values: { period: 'December 1' },
    })
  })

  it('write the month in words in each language', () => {
    const sent = { what: 'sent', at: '2026-12-02T08:00:00.000Z' } as const

    expect(getSummaryStatusText(sent, 'ru', 'UTC').values).toEqual({
      date: '2 декабря',
    })
    expect(getSummaryStatusText(sent, 'es', 'UTC').values).toEqual({
      date: '2 de diciembre',
    })
    expect(getSummaryStatusText(sent, 'ja', 'UTC').values).toEqual({
      date: '12月2日',
    })
  })

  it('write a period of several days as one span', () => {
    expect(
      getSummaryStatusText(
        { what: 'nothing', firstDay: '2026-11-23', lastDay: '2026-11-29' },
        'en',
        'UTC',
      ).values?.period.replaceAll(/\s/g, ' '),
    ).toBe('November 23 – 29')
  })
})

describe('the hour summaries leave at', () => {
  it('is eight in the morning, as each language writes a time', () => {
    expect(getSummaryLeaveTime('en').replaceAll(/\s/g, ' ')).toBe('8:00 AM')
    // As the email's own "read at" line writes it.
    expect(getSummaryLeaveTime('ru')).toBe('8:00')
    expect(getSummaryLeaveTime('ja')).toBe('8:00')
  })
})
