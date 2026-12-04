import { describe, expect, it } from 'vitest'

import { activityUnknown } from './types'

describe('activityUnknown', () => {
  it('is true for time with neither active nor idle seconds, as from a phone', () => {
    expect(
      activityUnknown({
        trackedSeconds: 7200,
        activeSeconds: 0,
        idleSeconds: 0,
      }),
    ).toBe(true)
  })

  it('is false once any of the time was measured, even if all of it was idle', () => {
    expect(
      activityUnknown({
        trackedSeconds: 7200,
        activeSeconds: 0,
        idleSeconds: 600,
      }),
    ).toBe(false)
    expect(
      activityUnknown({
        trackedSeconds: 7200,
        activeSeconds: 600,
        idleSeconds: 0,
      }),
    ).toBe(false)
  })

  it('is false when nothing was tracked', () => {
    expect(
      activityUnknown({ trackedSeconds: 0, activeSeconds: 0, idleSeconds: 0 }),
    ).toBe(false)
  })
})
