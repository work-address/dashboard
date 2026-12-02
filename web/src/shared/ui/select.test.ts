import { describe, expect, it } from 'vitest'

import { filterSelectOptions } from './select'

const ZONES = [
  { value: 'America/New_York', label: 'America/New_York (UTC-5)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (UTC+9)' },
  { value: 'Europe/Lisbon', label: 'Europe/Lisbon (UTC+0)' },
]

describe('a select with a search box', () => {
  it('lists every option until something is typed', () => {
    expect(filterSelectOptions(ZONES, '')).toEqual(ZONES)
    expect(filterSelectOptions(ZONES, '   ')).toEqual(ZONES)
  })

  it('keeps the options whose label holds what was typed, in any case', () => {
    expect(
      filterSelectOptions(ZONES, 'TOKYO').map(({ value }) => value),
    ).toEqual(['Asia/Tokyo'])
    expect(
      filterSelectOptions(ZONES, 'utc+').map(({ value }) => value),
    ).toEqual(['Asia/Tokyo', 'Europe/Lisbon'])
  })

  it('finds a name written with spaces where the option has underscores', () => {
    expect(
      filterSelectOptions(ZONES, 'new york').map(({ value }) => value),
    ).toEqual(['America/New_York'])
  })

  it('takes the words in any order', () => {
    expect(
      filterSelectOptions(ZONES, 'lisbon europe').map(({ value }) => value),
    ).toEqual(['Europe/Lisbon'])
  })

  it('lists nothing when nothing matches', () => {
    expect(filterSelectOptions(ZONES, 'mars')).toEqual([])
  })
})
