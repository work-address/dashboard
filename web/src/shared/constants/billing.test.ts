import { describe, expect, it } from 'vitest'

import { PREMIUM_FREE_UNTIL, premiumFreeUntilText } from './billing'

const LAST_FREE_MOMENT = new Date(PREMIUM_FREE_UNTIL.getTime() - 1)

describe('premiumFreeUntilText', () => {
  it.each([
    ['en', 'February 1, 2027'],
    ['es', '1 de febrero de 2027'],
    ['ja', '2027年2月1日'],
    ['ru', '1 февраля 2027 г.'],
    ['zh', '2027年2月1日'],
  ])('names the day in %s', (language, day) => {
    expect(premiumFreeUntilText(language, LAST_FREE_MOMENT)).toBe(day)
  })

  it('says nothing from the moment Premium is paid', () => {
    expect(premiumFreeUntilText('en', PREMIUM_FREE_UNTIL)).toBeNull()
  })
})
