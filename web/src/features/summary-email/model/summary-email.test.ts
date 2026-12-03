import { describe, expect, it } from 'vitest'

import {
  canConfirmSummaryEmail,
  canTickSummary,
  getBrowserZoneHint,
  getSummaryBlockText,
  getSummaryConfirmationFailed,
  getSummaryConfirmationSent,
  getSummaryForm,
  getSummaryLeaveTime,
  getSummaryLinkToken,
  getSummaryPeriodText,
  getSummaryStatus,
  getSummaryStatusText,
  getSummaryTestFailed,
  getSummaryTestRequest,
  getSummaryTestSent,
  getTimeZoneOptions,
  isSummaryFormDirty,
  shouldInviteToSummaries,
  toggleSummaryKind,
} from './summary-email'

import type { SummaryEmailState, SummaryKind } from '@/entities/summary-email'

import en from '@/shared/i18n/locales/en.json'
import es from '@/shared/i18n/locales/es.json'
import ja from '@/shared/i18n/locales/ja.json'
import ru from '@/shared/i18n/locales/ru.json'
import zh from '@/shared/i18n/locales/zh.json'

/** The dashboard's words in a language, with their places filled. */
const wordsOf =
  (locale: Record<string, string>) =>
  (key: string, values: Record<string, string | number> = {}) =>
    Object.entries(values).reduce(
      (text, [name, value]) => text.split(`{{${name}}}`).join(String(value)),
      locale[key] ?? key,
    )
const english = wordsOf(en)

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

const kindState = (
  kind: SummaryKind,
  fields: Partial<SummaryEmailState['kinds'][number]> = {},
): SummaryEmailState['kinds'][number] => ({
  kind,
  ticked: false,
  blockedBy: null,
  lastSentAt: null,
  latest: null,
  ...fields,
})

const tab = (fields: Partial<SummaryEmailState> = {}): SummaryEmailState => ({
  email: 'ana@example.com',
  emailConfirmed: true,
  blockedBy: null,
  timeZone: null,
  kinds: [kindState('daily')],
  ...fields,
})

const ticked = (fields: Partial<SummaryEmailState> = {}) =>
  tab({
    timeZone: 'Europe/Lisbon',
    kinds: [kindState('daily', { ticked: true })],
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

  it('shows the monthly disabled on a plan that keeps less than a month', () => {
    const free = (monthlyTicked: boolean) =>
      tab({
        kinds: [
          kindState('daily'),
          kindState('weekly'),
          kindState('monthly', {
            ticked: monthlyTicked,
            blockedBy: 'needs-premium',
          }),
        ],
      })

    expect(canTickSummary(free(false), 'daily')).toBe(true)
    expect(canTickSummary(free(false), 'weekly')).toBe(true)
    expect(canTickSummary(free(false), 'monthly')).toBe(false)
    // A tick from before the plan ended stays, and shows disabled too.
    expect(canTickSummary(free(true), 'monthly')).toBe(false)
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
  const daily = (fields: Partial<SummaryEmailState['kinds'][number]>) =>
    kindState('daily', { ticked: true, ...fields })
  const latest = (outcome: 'sent' | 'nothing' | 'missed' | 'held') => ({
    firstDay: '2026-12-01',
    lastDay: '2026-12-01',
    outcome,
  })
  const tuesday = {
    kind: 'daily',
    firstDay: '2026-12-01',
    lastDay: '2026-12-01',
  }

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
      { what: 'nothing', ...tuesday },
    ])
    expect(
      getSummaryStatus(
        daily({
          lastSentAt: '2026-11-30T08:00:00.000Z',
          latest: latest('nothing'),
        }),
      ),
    ).toEqual([
      { what: 'nothing', ...tuesday },
      { what: 'sent', at: '2026-11-30T08:00:00.000Z' },
    ])
  })

  it('say that a summary was not delivered', () => {
    expect(getSummaryStatus(daily({ latest: latest('missed') }))).toEqual([
      { what: 'missed', ...tuesday },
    ])
  })

  it('leave one the plan held back to the reason beside its checkbox', () => {
    expect(
      getSummaryStatus(
        kindState('monthly', {
          ticked: true,
          blockedBy: 'needs-premium',
          lastSentAt: '2026-11-01T08:00:00.000Z',
          latest: {
            firstDay: '2026-11-01',
            lastDay: '2026-11-30',
            outcome: 'held',
          },
        }),
      ),
    ).toEqual([{ what: 'sent', at: '2026-11-01T08:00:00.000Z' }])
  })
})

describe('the status lines’ words', () => {
  it('name the day a summary was sent, on the owner’s calendar', () => {
    expect(
      getSummaryStatusText(
        { what: 'sent', at: '2026-12-02T08:00:00.000Z' },
        'en',
        'Europe/Lisbon',
        english,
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
        english,
      ).values,
    ).toEqual({ date: 'December 3' })
  })

  it('name the period that had no email, whatever zone the reader is in', () => {
    const day = {
      kind: 'daily',
      firstDay: '2026-12-01',
      lastDay: '2026-12-01',
    } as const

    expect(
      getSummaryStatusText(
        { what: 'nothing', ...day },
        'en',
        'America/Los_Angeles',
        english,
      ),
    ).toEqual({
      key: 'summaryEmails.status.nothingDaily',
      values: { period: 'December 1' },
    })
    expect(
      getSummaryStatusText(
        { what: 'missed', ...day },
        'en',
        'Asia/Tokyo',
        english,
      ),
    ).toEqual({
      key: 'summaryEmails.status.missedDaily',
      values: { period: 'December 1' },
    })
  })

  it('write the month in words in each language', () => {
    const sent = { what: 'sent', at: '2026-12-02T08:00:00.000Z' } as const

    expect(getSummaryStatusText(sent, 'ru', 'UTC', english).values).toEqual({
      date: '2 декабря',
    })
    expect(getSummaryStatusText(sent, 'es', 'UTC', english).values).toEqual({
      date: '2 de diciembre',
    })
    expect(getSummaryStatusText(sent, 'ja', 'UTC', english).values).toEqual({
      date: '12月2日',
    })
  })

  /** The whole line, as the tab shows it. */
  const line = (
    what: 'nothing' | 'missed',
    kind: SummaryKind,
    firstDay: string,
    lastDay: string,
    language = 'en',
    locale: Record<string, string> = en,
  ) => {
    const words = wordsOf(locale)
    const { key, values } = getSummaryStatusText(
      { what, kind, firstDay, lastDay },
      language,
      'UTC',
      words,
    )

    return words(key, values)
  }

  it('read as the record’s sample for a week', () => {
    expect(line('nothing', 'weekly', '2026-11-23', '2026-11-29')).toBe(
      'Nothing tracked November 23 to 29, so nothing was sent',
    )
    expect(line('missed', 'weekly', '2026-11-30', '2026-12-06')).toBe(
      "The summary for November 30 to December 6 wasn't delivered",
    )
  })

  it('word a day and a month as English does', () => {
    expect(line('nothing', 'daily', '2026-12-01', '2026-12-01')).toBe(
      'Nothing tracked on December 1, so nothing was sent',
    )
    expect(line('nothing', 'monthly', '2026-11-01', '2026-11-30')).toBe(
      'Nothing tracked in November 2026, so nothing was sent',
    )
    expect(line('missed', 'monthly', '2026-11-01', '2026-11-30')).toBe(
      "The summary for November 2026 wasn't delivered",
    )
  })

  it('word a day, a week and a month in the other four languages', () => {
    const three = (language: string, locale: Record<string, string>) => [
      line('nothing', 'daily', '2026-12-01', '2026-12-01', language, locale),
      line('nothing', 'weekly', '2026-11-23', '2026-11-29', language, locale),
      line('missed', 'monthly', '2026-11-01', '2026-11-30', language, locale),
    ]

    expect(three('es', es)).toEqual([
      'Sin tiempo registrado el 1 de diciembre, así que no se envió nada',
      'Sin tiempo registrado del 23 al 29 de noviembre, así que no se envió nada',
      'El resumen de noviembre de 2026 no se entregó',
    ])
    expect(three('ru', ru)).toEqual([
      'За 1 декабря время не учитывалось, поэтому ничего не отправлено',
      'За 23–29 ноября время не учитывалось, поэтому ничего не отправлено',
      'Сводку за ноябрь 2026 г. не удалось доставить',
    ])
    expect(three('ja', ja)).toEqual([
      '12月1日は記録された時間がなかったため、送信されませんでした',
      '11月23日～29日は記録された時間がなかったため、送信されませんでした',
      '2026年11月のサマリーは配信されませんでした',
    ])
    expect(three('zh', zh)).toEqual([
      '12月1日没有记录时间，因此没有发送',
      '11月23日至29日没有记录时间，因此没有发送',
      '2026年11月的摘要未能送达',
    ])
  })

  it('write a week over a month’s end with both months', () => {
    expect(
      getSummaryPeriodText('weekly', '2026-11-30', '2026-12-06', 'en', english),
    ).toBe('November 30 to December 6')
    expect(
      getSummaryPeriodText(
        'weekly',
        '2026-11-30',
        '2026-12-06',
        'ru',
        wordsOf(ru),
      ),
    ).toBe('30 ноября – 6 декабря')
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

describe('a link from a summary email', () => {
  it('carries its secret after the # of its address', () => {
    expect(getSummaryLinkToken('#a-links-secret')).toBe('a-links-secret')
    expect(getSummaryLinkToken('')).toBe('')
    expect(getSummaryLinkToken('#')).toBe('')
  })
})

describe('confirming a wallet account’s email', () => {
  const unconfirmed = (fields: Partial<SummaryEmailState> = {}) =>
    tab({
      emailConfirmed: false,
      blockedBy: 'email-not-confirmed',
      ...fields,
    })

  it('is offered for an address that is not proven the account’s own', () => {
    expect(canConfirmSummaryEmail(unconfirmed())).toBe(true)
    // Whatever else stands in the way of a summary: the tab shows whether
    // the address is confirmed.
    expect(
      canConfirmSummaryEmail(unconfirmed({ blockedBy: 'no-project' })),
    ).toBe(true)
  })

  it('is not offered where there is nothing to confirm, or no way to', () => {
    // A Google account, or an address already confirmed.
    expect(canConfirmSummaryEmail(tab())).toBe(false)
    // No email on the profile: the tab says where to add one.
    expect(
      canConfirmSummaryEmail(
        unconfirmed({ email: null, blockedBy: 'no-email' }),
      ),
    ).toBe(false)
    // A server that sends no email cannot send the link.
    expect(
      canConfirmSummaryEmail(unconfirmed({ blockedBy: 'mail-not-set-up' })),
    ).toBe(false)
  })

  it('says where the link went, and in the demo that none was sent', () => {
    expect(getSummaryConfirmationSent('ana@example.com', false)).toEqual({
      type: 'success',
      messageKey: 'summaryEmails.confirm.sent',
      values: { email: 'ana@example.com' },
    })
    expect(getSummaryConfirmationSent('ana@example.com', true)).toEqual({
      type: 'info',
      messageKey: 'summaryEmails.test.demo',
    })
  })

  it('says why a link did not go', () => {
    expect(getSummaryConfirmationFailed({ kind: 'too-soon' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.confirm.tooSoon',
    })
    expect(getSummaryConfirmationFailed({ kind: 'capped' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.confirm.capped',
    })
    expect(
      getSummaryConfirmationFailed({ kind: 'refused', reason: 'EAUTH' }),
    ).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.test.refused',
      values: { reason: 'EAUTH' },
    })
    expect(getSummaryConfirmationFailed({ kind: 'failed' })).toEqual({
      type: 'error',
      messageKey: 'summaryEmails.confirm.failed',
    })
    // Nothing left to confirm: the tab reads its state again and shows it.
    expect(getSummaryConfirmationFailed({ kind: 'blocked' })).toBeNull()
  })
})

describe('the Dashboard’s line about summaries', () => {
  it('shows until a summary is ticked', () => {
    expect(shouldInviteToSummaries(tab())).toBe(true)
    expect(shouldInviteToSummaries(ticked())).toBe(false)
    expect(shouldInviteToSummaries(null)).toBe(false)
  })

  it('shows only where a summary could ever be sent to an owner', () => {
    expect(shouldInviteToSummaries(tab({ blockedBy: 'no-project' }))).toBe(
      false,
    )
    expect(shouldInviteToSummaries(tab({ blockedBy: 'mail-not-set-up' }))).toBe(
      false,
    )
    // An email to add or to confirm is one visit to the tab away.
    expect(shouldInviteToSummaries(tab({ blockedBy: 'no-email' }))).toBe(true)
  })
})

describe('the limits that are not the account’s own', () => {
  it('are told in words of their own, for a link and for a test', () => {
    const key = (message: { messageKey: string } | null) => message?.messageKey

    expect(key(getSummaryConfirmationFailed({ kind: 'address-capped' }))).toBe(
      'summaryEmails.confirm.addressCapped',
    )
    expect(key(getSummaryConfirmationFailed({ kind: 'server-capped' }))).toBe(
      'summaryEmails.serverCapped',
    )
    expect(key(getSummaryTestFailed({ kind: 'server-capped' }))).toBe(
      'summaryEmails.serverCapped',
    )
    for (const locale of [en, es, ja, ru, zh] as Record<string, string>[]) {
      expect(locale['summaryEmails.confirm.addressCapped']).toBeTruthy()
      expect(locale['summaryEmails.serverCapped']).toBeTruthy()
    }
  })
})
