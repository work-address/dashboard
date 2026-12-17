import { useUnit } from 'effector-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import {
  $dashboardProjects,
  $isDashboardOwner,
  buildBrowserTime,
  dashboardStatisticsRequested,
} from '../../model'
import { DashboardWidget } from '../dashboard-widget'

import { $projectsLoading } from '@/entities/projects'
import {
  statisticsProjectDomainsQuery,
  websiteName,
} from '@/entities/statistics'
import {
  formatCompactDurationFromMinutes,
  formatDurationFromMinutes,
  ShareList,
  type ShareRow,
} from '@/shared'

const WEBSITE_COLOR = 'var(--ui-chart-3)'
const OTHER_COLOR = 'var(--ui-chart-other)'

/**
 * Browser time: the websites the active Chrome tab showed, per project. It
 * divides the browser's share of active time and never adds time.
 */
export const DashboardBrowserTime = () => {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? i18n.language

  const {
    selectedProjects,
    projectsLoading,
    isOwner,
    rows,
    pending,
    failed,
    retry,
  } = useUnit({
    selectedProjects: $dashboardProjects,
    projectsLoading: $projectsLoading,
    isOwner: $isDashboardOwner,
    rows: statisticsProjectDomainsQuery.$data,
    pending: statisticsProjectDomainsQuery.$pending,
    failed: statisticsProjectDomainsQuery.$failed,
    retry: dashboardStatisticsRequested,
  })

  // Every selected project, not only those recording websites now: time
  // recorded before the switch was turned off still belongs to the period.
  const projects = useMemo(
    () => buildBrowserTime(selectedProjects, rows ?? []),
    [selectedProjects, rows],
  )

  const tracking = selectedProjects.some(
    (project) => project.trackBrowserDomains,
  )
  const emptyKey = `${tracking ? 'noBrowserTime' : 'trackingOff'}.${
    isOwner ? 'owner' : 'other'
  }`

  const shareRows = (project: (typeof projects)[number]): ShareRow[] => [
    ...project.websites.map((website) => ({
      key: website.domain,
      title: websiteName(website.domain, t),
      color: WEBSITE_COLOR,
      value: website.seconds,
      share: website.seconds / project.seconds,
    })),
    ...(project.otherSeconds > 0
      ? [
          {
            key: '__other',
            title: t('dashboard.browserTime.other'),
            color: OTHER_COLOR,
            value: project.otherSeconds,
            share: project.otherSeconds / project.seconds,
          },
        ]
      : []),
  ]

  const describe = (seconds: number) =>
    seconds > 0 && seconds < 60
      ? t('common.duration.underMinute')
      : formatDurationFromMinutes(Math.round(seconds / 60), t)

  return (
    <DashboardWidget
      title={t('dashboard.browserTime.title')}
      loading={projectsLoading || (pending && rows === null)}
      failed={failed}
      onRetry={retry}
      empty={
        projects.length === 0
          ? {
              title: t(`dashboard.browserTime.empty.${emptyKey}.title`),
              description: t(
                `dashboard.browserTime.empty.${emptyKey}.description`,
              ),
            }
          : undefined
      }
    >
      <Projects>
        {projects.map((project) => (
          <li key={project.projectId}>
            <Header>
              <ProjectTitle title={project.title}>{project.title}</ProjectTitle>
              <Total>{describe(project.seconds)}</Total>
            </Header>
            <ShareList
              rows={shareRows(project)}
              formatValue={(seconds) =>
                formatCompactDurationFromMinutes(seconds / 60, language)
              }
              describeValue={describe}
            />
          </li>
        ))}
      </Projects>
    </DashboardWidget>
  )
}

const Projects = styled.ul`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ui-space-5);
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    min-width: 0;
  }
`

const Header = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--ui-space-3);
  min-width: 0;
  margin-bottom: var(--ui-space-3);
`

const ProjectTitle = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--ui-ink);
  font-size: var(--ui-body-size);
  font-weight: var(--ui-weight-semibold);
  white-space: nowrap;
  text-overflow: ellipsis;
`

const Total = styled.span`
  flex: none;
  color: var(--ui-muted);
  font-size: var(--ui-meta-size);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`
