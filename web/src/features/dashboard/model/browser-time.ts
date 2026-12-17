import type { StatisticsProjectDomainRow } from '@/entities/statistics'

/** Websites listed under a project before the rest roll into "Other". */
export const MAX_WEBSITES = 5

export type BrowserTimeWebsite = { domain: string; seconds: number }

export type BrowserTimeProject = {
  projectId: string
  title: string
  seconds: number
  websites: BrowserTimeWebsite[]
  /** The websites past `MAX_WEBSITES`, together. */
  otherSeconds: number
}

/**
 * Browser time per project: its websites by time, longest first, and the
 * projects with the most browser time first. Projects without any are left
 * out; projects not in `projects` (filtered away) too.
 */
export const buildBrowserTime = (
  projects: { id?: string; title: string }[],
  rows: StatisticsProjectDomainRow[],
): BrowserTimeProject[] => {
  const byProject = new Map<string, BrowserTimeWebsite[]>()

  for (const row of rows) {
    if (row.seconds <= 0 || !row.domain) {
      continue
    }
    byProject.set(row.projectId, [
      ...(byProject.get(row.projectId) ?? []),
      { domain: row.domain, seconds: row.seconds },
    ])
  }

  return projects
    .map((project, index) => {
      const websites = [...(byProject.get(project.id ?? '') ?? [])].sort(
        (a, b) => b.seconds - a.seconds || a.domain.localeCompare(b.domain),
      )
      const sum = (list: BrowserTimeWebsite[]) =>
        list.reduce((total, website) => total + website.seconds, 0)

      return {
        index,
        projectId: project.id ?? '',
        title: project.title,
        seconds: sum(websites),
        websites: websites.slice(0, MAX_WEBSITES),
        otherSeconds: sum(websites.slice(MAX_WEBSITES)),
      }
    })
    .filter((project) => project.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds || a.index - b.index)
    .map(({ index: _index, ...project }) => project)
}
