import { describe, expect, it } from 'vitest'

import { getTimeWebsites } from './time-dialog-processes'

import type { Time } from '@/entities/time'

describe('getTimeWebsites', () => {
  it('adds up the minutes on each website across apps, skipping no domain', () => {
    const time = {
      apps: [
        {
          name: 'Google Chrome',
          seconds: 360,
          titles: [
            { title: null, domain: 'github.com', seconds: 240 },
            { title: null, domain: null, seconds: 60 },
          ],
        },
        {
          name: 'Chromium',
          seconds: 60,
          titles: [{ title: null, domain: 'github.com', seconds: 60 }],
        },
        { name: 'Code', seconds: 60 },
      ],
    } as unknown as Pick<Time, 'apps'>

    expect(getTimeWebsites(time)).toEqual([{ name: 'github.com', minutes: 5 }])
    expect(getTimeWebsites({ apps: undefined })).toEqual([])
  })
})
