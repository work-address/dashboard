import { setupServer } from 'msw/node'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { handlers } from './handlers'
import { DEMO_ACCESS_TOKEN } from './session'
import { demoDb, resetDemoDbForTests } from './store'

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
    expect(await state()).toEqual({ email: me().email, blockedBy: null })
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

    expect(await state()).toEqual({
      email: 'new@example.com',
      blockedBy: 'email-not-confirmed',
    })
    expect((await sendTest()).body).toMatchObject({
      name: 'SummaryEmailUnavailableException',
      reason: 'email-not-confirmed',
    })

    await call('put', '/user', { email: null })

    expect(await state()).toEqual({ email: null, blockedBy: 'no-email' })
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

    expect(await state()).toEqual({
      email: 'ana@example.com',
      blockedBy: null,
    })
  })

  it('answers the test button once a minute', async () => {
    expect((await sendTest()).status).toBe(204)

    const again = await sendTest()

    expect(again.status).toBe(429)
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
})
