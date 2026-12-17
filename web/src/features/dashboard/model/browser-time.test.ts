import { describe, expect, it } from 'vitest'

import { buildBrowserTime } from './browser-time'

const row = (projectId: string, domain: string, seconds: number) => ({
  projectId,
  domain,
  seconds,
})

describe('buildBrowserTime', () => {
  it('lists websites longest first and projects with the most time first', () => {
    const result = buildBrowserTime(
      [
        { id: 'a', title: 'Alpha' },
        { id: 'b', title: 'Beta' },
        { id: 'c', title: 'Gamma' },
      ],
      [
        row('a', 'github.com', 60),
        row('b', 'docs.google.com', 120),
        row('b', 'github.com', 600),
        row('x', 'filtered.example', 9999),
      ],
    )

    expect(result.map((project) => project.projectId)).toEqual(['b', 'a'])
    expect(result[0]).toEqual({
      projectId: 'b',
      title: 'Beta',
      seconds: 720,
      websites: [
        { domain: 'github.com', seconds: 600 },
        { domain: 'docs.google.com', seconds: 120 },
      ],
      otherSeconds: 0,
    })
  })

  it('rolls websites past the fifth into other', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map((n) => row('a', `s${n}.com`, n))
    const [project] = buildBrowserTime([{ id: 'a', title: 'Alpha' }], rows)

    expect(project.websites.map((website) => website.domain)).toEqual([
      's7.com',
      's6.com',
      's5.com',
      's4.com',
      's3.com',
    ])
    expect(project.otherSeconds).toBe(3)
    expect(project.seconds).toBe(28)
  })
})
