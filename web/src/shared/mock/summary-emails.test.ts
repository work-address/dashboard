import { setupServer } from 'msw/node'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { handlers } from './handlers'
import { DEMO_ACCESS_TOKEN } from './session'
import { demoDb, resetDemoDbForTests } from './store'
import { saveSummaryEmails, summaryEmailState } from './summary-emails'

const server = setupServer(...handlers)

/** A request to the demo; `session: false` sends it as someone signed out. */
const call = async (
  method: string,
  path: string,
  body?: unknown,
  { session = true } = {},
) => {
  const response = await fetch(`http://demo.test/api${path}`, {
    method,
    headers: {
      ...(session ? { authorization: DEMO_ACCESS_TOKEN } : {}),
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()

  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    retryAfter: response.headers.get('retry-after'),
  }
}

const state = async () => (await call('get', '/summary-emails')).body

const sendTest = (fields: Record<string, unknown> = {}) =>
  call('post', '/summary-emails/test', {
    timeZone: 'Europe/Lisbon',
    language: 'en',
    ...fields,
  })

/** The tab saved with these kinds ticked. */
const saveKinds = (kinds: string[]) =>
  call('put', '/summary-emails', {
    kinds,
    timeZone: 'Asia/Tokyo',
    language: 'en',
  })

const me = () => {
  const db = demoDb()

  return db.users.find((user) => user.id === db.meId)!
}

/**
 * Summary emails in the demo (docs/summary-emails.md, "The demo"): the tab
 * opens with sample state, and its test button is answered as the API would
 * answer it, though the demo sends no email.
 */
describe('summary emails in the demo', () => {
  beforeAll(() => server.listen())
  afterAll(() => server.close())
  // Each test starts from the demo as it first opens: an owner's.
  beforeEach(() => resetDemoDbForTests())

  it('opens on an owner whose email is confirmed', async () => {
    expect(me().email).toContain('@')
    expect(await state()).toMatchObject({
      email: me().email,
      blockedBy: null,
    })
  })

  it('asks for a session', async () => {
    expect(
      (await call('get', '/summary-emails', undefined, { session: false }))
        .status,
    ).toBe(401)
    expect(
      (
        await call(
          'post',
          '/summary-emails/test',
          { timeZone: 'UTC', language: 'en' },
          { session: false },
        )
      ).status,
    ).toBe(401)
  })

  it('counts a changed profile email as not confirmed, and none as none', async () => {
    await call('put', '/user', { email: 'new@example.com' })

    expect(await state()).toMatchObject({
      email: 'new@example.com',
      blockedBy: 'email-not-confirmed',
    })
    expect((await sendTest()).body).toMatchObject({
      name: 'SummaryEmailUnavailableException',
      reason: 'email-not-confirmed',
    })

    await call('put', '/user', { email: null })

    expect(await state()).toMatchObject({ email: null, blockedBy: 'no-email' })
    expect((await sendTest()).status).toBe(409)
  })

  it('covers owned projects: closed ones count, deleted ones do not', async () => {
    const db = demoDb()
    const own = db.projects.filter((project) => project.ownerId === db.meId)

    expect(own.length).toBeGreaterThan(0)

    for (const project of own) {
      project.state = 'Inactive'
    }
    expect((await state()).blockedBy).toBeNull()

    for (const project of own) {
      project.deletedAt = new Date().toISOString()
    }
    expect((await state()).blockedBy).toBe('no-project')
    expect((await sendTest()).body.reason).toBe('no-project')
  })

  it('takes a Google account’s address as its email', async () => {
    me().address = 'ana@example.com'
    me().email = null

    expect(await state()).toMatchObject({
      email: 'ana@example.com',
      blockedBy: null,
    })
  })

  it('answers the test button once a minute', async () => {
    expect((await sendTest()).status).toBe(204)

    const again = await sendTest()

    expect(again.status).toBe(429)
    expect(again.body.reason).toBe('too-soon')
    expect(Number(again.retryAfter)).toBeGreaterThan(0)
    expect(Number(again.retryAfter)).toBeLessThanOrEqual(60)

    // A minute on, the button answers again.
    const db = demoDb()

    db.summaryTestAt[db.meId] -= 60_000
    expect((await sendTest()).status).toBe(204)
  })

  it('refuses a request the API would refuse, without spending the minute', async () => {
    for (const fields of [
      { timeZone: 'Atlantis/Nowhere' },
      { timeZone: '+01:00' },
      { timeZone: '' },
      { timeZone: 42 },
      { language: 'fr' },
      { language: null },
      { to: 'someone-else@example.com' },
    ]) {
      expect((await sendTest(fields)).status, JSON.stringify(fields)).toBe(400)
    }

    expect((await sendTest({ language: 'ja' })).status).toBe(204)
  })

  it('opens with the daily and the weekly ticked and sent, as sample state', async () => {
    const { timeZone, kinds } = await state()
    const [daily, weekly, monthly] = kinds

    expect(timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(kinds.map((kind: { kind: string }) => kind.kind)).toEqual([
      'daily',
      'weekly',
      'monthly',
    ])
    expect(daily).toMatchObject({ kind: 'daily', ticked: true })
    expect(daily.latest.outcome).toBe('sent')
    expect(daily.latest.firstDay).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(daily.latest.lastDay).toBe(daily.latest.firstDay)
    // Sent at 8:00 the morning after that day, which is in the last day.
    expect(Date.now() - Date.parse(daily.lastSentAt)).toBeGreaterThanOrEqual(0)
    expect(Date.now() - Date.parse(daily.lastSentAt)).toBeLessThan(
      25 * 3_600_000,
    )

    // The weekly went on the last Monday, about the seven days before it.
    expect(weekly).toMatchObject({ ticked: true, blockedBy: null })
    expect(weekly.latest.outcome).toBe('sent')
    expect(new Date(`${weekly.latest.firstDay}T00:00:00Z`).getUTCDay()).toBe(1)
    expect(new Date(`${weekly.latest.lastDay}T00:00:00Z`).getUTCDay()).toBe(0)
    expect(
      Date.parse(`${weekly.latest.lastDay}T00:00:00Z`) -
        Date.parse(`${weekly.latest.firstDay}T00:00:00Z`),
    ).toBe(6 * 86_400_000)
    expect(Date.now() - Date.parse(weekly.lastSentAt)).toBeLessThan(
      8 * 86_400_000,
    )

    expect(monthly).toMatchObject({ ticked: false, lastSentAt: null })
  })

  it('reads a monthly as sent on the 1st, about the month before', async () => {
    me().premium = true

    // Ticked in mid-November; it is the morning of 3 December in Lisbon.
    const saved = saveSummaryEmails(
      demoDb(),
      me(),
      { kinds: ['monthly'], timeZone: 'Europe/Lisbon', language: 'en' },
      Date.parse('2026-11-15T12:00:00Z'),
    )
    const [, , monthly] = summaryEmailState(
      demoDb(),
      saved,
      Date.parse('2026-12-03T09:00:00Z'),
    ).kinds

    expect(monthly).toEqual({
      kind: 'monthly',
      ticked: true,
      blockedBy: null,
      lastSentAt: '2026-12-01T08:00:00.000Z',
      latest: {
        firstDay: '2026-11-01',
        lastDay: '2026-11-30',
        outcome: 'sent',
      },
    })
  })

  it('lets the monthly be ticked only on a plan that keeps a month', async () => {
    const monthly = async () => (await state()).kinds[2]

    me().premium = false
    expect(await monthly()).toMatchObject({ blockedBy: 'needs-premium' })

    const refused = await saveKinds(['daily', 'weekly', 'monthly'])

    expect(refused.status).toBe(409)
    expect(refused.body.reason).toBe('needs-premium')
    // Daily and weekly work on every plan.
    expect((await saveKinds(['daily', 'weekly'])).status).toBe(200)

    me().premium = true
    expect((await saveKinds(['daily', 'weekly', 'monthly'])).status).toBe(200)

    // The tick survives the plan's end, and nothing reads as sent.
    me().premium = false
    expect((await saveKinds(['daily', 'weekly', 'monthly'])).status).toBe(200)
    expect(await monthly()).toEqual({
      kind: 'monthly',
      ticked: true,
      blockedBy: 'needs-premium',
      lastSentAt: null,
      latest: null,
    })
  })

  it('saves the tab, and a new tick has nothing sent yet', async () => {
    const save = (fields: Record<string, unknown> = {}) =>
      call('put', '/summary-emails', {
        kinds: ['daily'],
        timeZone: 'Asia/Tokyo',
        language: 'ja',
        ...fields,
      })

    const unticked = await save({ kinds: [] })

    expect(unticked.status).toBe(200)
    expect(unticked.body).toEqual({
      email: me().email,
      emailConfirmed: true,
      blockedBy: null,
      timeZone: 'Asia/Tokyo',
      kinds: ['daily', 'weekly', 'monthly'].map((kind) => ({
        kind,
        ticked: false,
        blockedBy: null,
        lastSentAt: null,
        latest: null,
      })),
    })

    // Ticked now: its first summary is the next one due.
    expect((await save()).body.kinds[0]).toEqual({
      kind: 'daily',
      ticked: true,
      blockedBy: null,
      lastSentAt: null,
      latest: null,
    })
    expect(await state()).toMatchObject({ timeZone: 'Asia/Tokyo' })
    expect(me().summaryEmails).toMatchObject({ language: 'ja' })

    for (const fields of [
      { timeZone: 'Atlantis/Nowhere' },
      { language: 'fr' },
      { kinds: ['hourly'] },
      { kinds: ['daily', 'daily'] },
      { kinds: 'daily' },
      { to: 'someone-else@example.com' },
    ]) {
      expect((await save(fields)).status, JSON.stringify(fields)).toBe(400)
    }
  })

  it('ticks a summary only where one can be sent, and keeps one that is ticked', async () => {
    await saveKinds([])
    await call('put', '/user', { email: 'new@example.com' })

    const refused = await saveKinds(['daily'])

    expect(refused.status).toBe(409)
    expect(refused.body.reason).toBe('email-not-confirmed')
    expect((await saveKinds([])).status).toBe(200)

    // One ticked while the email was confirmed stays through such a change.
    resetDemoDbForTests()
    await call('put', '/user', { email: 'other@example.com' })
    expect((await saveKinds(['daily'])).body.kinds[0].ticked).toBe(true)
  })

  it('answers five test emails in any 24 hours', async () => {
    const db = demoDb()

    for (let sent = 1; sent <= 5; sent++) {
      expect((await sendTest()).status, `test ${sent}`).toBe(204)
      // The minute between two tries passes.
      db.summaryTestAt[db.meId] -= 60_000
    }

    const sixth = await sendTest()

    expect(sixth.status).toBe(429)
    expect(sixth.body).toMatchObject({
      name: 'SummaryTestLimitedException',
      reason: 'daily-cap',
    })
    expect(Number(sixth.retryAfter)).toBeGreaterThan(23 * 3600)

    // A day on, the first of them no longer counts.
    me().summaryEmails!.tests![0] = new Date(
      Date.now() - 24 * 3_600_000 - 1000,
    ).toISOString()
    expect((await sendTest()).status).toBe(204)
  })

  it('knows no unsubscribe link, since it sends no email', async () => {
    for (const session of [true, false]) {
      expect(
        (
          await call(
            'post',
            '/summary-emails/unsubscribe',
            { token: 'a-links-secret' },
            { session },
          )
        ).status,
      ).toBe(404)
      expect(
        (
          await call(
            'post',
            '/summary-emails/unsubscribe/a-links-secret',
            undefined,
            { session },
          )
        ).status,
      ).toBe(404)
    }
    // Nothing was switched off by asking.
    expect((await state()).kinds[0].ticked).toBe(true)
  })

  it('answers "Send confirmation link" as the API does, and sends nothing', async () => {
    const ask = (fields: Record<string, unknown> = {}) =>
      call('post', '/summary-emails/confirmation', {
        language: 'en',
        ...fields,
      })

    // The demo's own account opens confirmed: there is nothing to confirm.
    expect(await state()).toMatchObject({ emailConfirmed: true })
    expect((await ask()).status).toBe(409)

    // A changed profile email is a new one.
    await call('put', '/user', { email: 'new@example.com' })
    expect(await state()).toMatchObject({
      email: 'new@example.com',
      emailConfirmed: false,
      blockedBy: 'email-not-confirmed',
    })
    expect((await ask({ language: 'fr' })).status).toBe(400)
    expect((await ask()).status).toBe(204)

    // One a minute.
    const second = await ask()

    expect(second.status).toBe(429)
    expect(second.body).toMatchObject({
      name: 'SummaryConfirmLimitedException',
      reason: 'too-soon',
    })
    expect(Number(second.retryAfter)).toBeGreaterThan(0)

    // Nothing was sent, so the address stays as it was.
    expect(await state()).toMatchObject({ emailConfirmed: false })

    // And five in 24 hours.
    const db = demoDb()

    for (let sent = 1; sent < 5; sent++) {
      db.summaryConfirmAt[db.meId] -= 60_000
      expect((await ask()).status, String(sent)).toBe(204)
    }
    db.summaryConfirmAt[db.meId] -= 60_000

    const sixth = await ask()

    expect(sixth.status).toBe(429)
    expect(sixth.body.reason).toBe('daily-cap')

    // Spelled another way, the address that was confirmed still is.
    await call('put', '/user', { email: me().confirmedEmail?.toUpperCase() })
    expect(await state()).toMatchObject({ emailConfirmed: true })
  })

  it('knows no confirmation link, since it sends no email', async () => {
    expect(
      (
        await call(
          'post',
          '/summary-emails/confirmation/confirm',
          { token: 'a-links-secret' },
          { session: false },
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await call(
          'post',
          '/summary-emails/confirmation',
          {},
          { session: false },
        )
      ).status,
    ).toBe(401)
  })
})
