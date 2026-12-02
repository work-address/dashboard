import { allSettled, fork } from 'effector'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { $summaryInvited, SummaryInviteGate } from './summary-invite.model'

const { readState } = vi.hoisted(() => ({ readState: vi.fn() }))

vi.mock('@/shared', async () => {
  const { runApi, runApiData } = await import('@/shared/lib/api')

  return {
    baseApi: { summaryEmailControllerState: readState },
    runApi,
    runApiData,
  }
})

const kind = (name: string, ticked = false) => ({
  kind: name,
  ticked,
  blockedBy: null,
  lastSentAt: null,
  latest: null,
})

const OWNER = {
  email: 'ana@example.com',
  emailConfirmed: true,
  blockedBy: null,
  timeZone: null,
  kinds: [kind('daily'), kind('weekly'), kind('monthly')],
}

/** The line as the Dashboard shows it once it has asked. */
const invited = async (state: unknown) => {
  const scope = fork()

  readState.mockResolvedValue({ data: state })
  await allSettled(SummaryInviteGate.open, { scope, params: {} })

  return scope.getState($summaryInvited)
}

beforeEach(() => {
  readState.mockReset()
})

describe('"Get these figures by email" under the Team figures', () => {
  it('shows to an owner who has no summary ticked', async () => {
    expect(await invited(OWNER)).toBe(true)
    expect(readState).toHaveBeenCalledOnce()
  })

  it('goes away once a summary is ticked', async () => {
    expect(
      await invited({
        ...OWNER,
        kinds: [kind('daily'), kind('weekly', true), kind('monthly')],
      }),
    ).toBe(false)
  })

  it('still shows where the owner’s email is to be added or confirmed', async () => {
    expect(await invited({ ...OWNER, blockedBy: 'email-not-confirmed' })).toBe(
      true,
    )
    expect(await invited({ ...OWNER, blockedBy: 'no-email' })).toBe(true)
  })

  it('does not show on a server that sends no email, or to someone who owns no project', async () => {
    expect(await invited({ ...OWNER, blockedBy: 'mail-not-set-up' })).toBe(
      false,
    )
    expect(await invited({ ...OWNER, blockedBy: 'no-project' })).toBe(false)
  })

  it('does not show before the answer is known, or when it never comes', async () => {
    expect(fork().getState($summaryInvited)).toBe(false)

    const scope = fork()

    readState.mockRejectedValue(new Error('Network Error'))
    await allSettled(SummaryInviteGate.open, { scope, params: {} })
    expect(scope.getState($summaryInvited)).toBe(false)
  })
})
