import { allSettled, fork } from 'effector'
import { describe, expect, it, vi } from 'vitest'

import { $plan, $user, fetchStatusFx, saveProfileMutation } from './index'

vi.hoisted(() => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  })
  vi.stubGlobal('window', globalThis)
})

const planOf = async (status: { billing?: boolean; premium?: boolean }) => {
  const scope = fork({
    handlers: [[fetchStatusFx, () => ({ id: 'me', ...status })]],
  })
  await allSettled(fetchStatusFx, { scope })

  return scope.getState($plan)
}

describe('$plan', () => {
  it('is unknown until the account is read', () => {
    expect(fork().getState($plan)).toBeNull()
  })

  it('follows the premium flag on a server with billing', async () => {
    expect(await planOf({ billing: true, premium: true })).toBe('premium')
    expect(await planOf({ billing: true, premium: false })).toBe('free')
    expect(await planOf({ billing: true })).toBe('free')
  })

  // Not "premium" either: the notice of its price must never show there.
  it('is self-hosted on a server without billing, whatever the flag', async () => {
    expect(await planOf({ billing: false, premium: false })).toBe('self-hosted')
    expect(await planOf({ billing: false, premium: true })).toBe('self-hosted')
  })

  it('outlives a saved profile, whose form knows nothing of billing', async () => {
    const scope = fork({
      values: [[$user, { id: 'me', billing: true, premium: false }]],
      handlers: [
        [saveProfileMutation.__.executeFx, () => ({})],
        // The re-read after a save fails, so only the save itself counts.
        [
          fetchStatusFx,
          () => {
            throw new Error('offline')
          },
        ],
      ],
    })
    vi.useFakeTimers()
    const settled = allSettled(saveProfileMutation.start, {
      scope,
      params: { name: 'New name' },
    })
    // A failed read is tried again later, and the scope waits for that.
    await vi.runAllTimersAsync()
    await settled
    vi.useRealTimers()

    expect(scope.getState($user)?.name).toBe('New name')
    expect(scope.getState($plan)).toBe('free')
  })
})
