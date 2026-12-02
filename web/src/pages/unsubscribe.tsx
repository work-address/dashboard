import { useUnit } from 'effector-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import styled from 'styled-components'

import {
  $summaryUnsubscribe,
  getSummaryLinkToken,
  summaryUnsubscribeRequested,
} from '@/features/summary-email'
import { routes } from '@/routes'
import {
  Button,
  LoadFailure,
  PageHelmet,
  RouteSkeleton,
  StateNotice,
} from '@/shared'

/**
 * Where a summary email's "Stop" link leads, for anyone who has the email:
 * the page switches that one kind off as it opens and says so. Only a
 * browser gets this far: a mail scanner that fetches the link's address
 * runs no page, so it switches nothing off.
 */
export default function UnsubscribePage() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  // Read once, then taken out of the address bar and the tab's history.
  const [token] = useState(() => getSummaryLinkToken(location.hash))

  const { answer, follow } = useUnit({
    answer: $summaryUnsubscribe,
    follow: summaryUnsubscribeRequested,
  })

  useEffect(() => {
    follow(token)
    navigate(routes.unsubscribe.build(), { replace: true })
  }, [follow, navigate, token])

  const settings = (
    <Link to={routes.settings.build({ tab: 'emails' })}>
      <Button variant="outline" color="neutral">
        {t('summaryEmails.unsubscribe.settings')}
      </Button>
    </Link>
  )

  return (
    <>
      <PageHelmet title={t('summaryEmails.title')} />
      {answer.status === 'working' ? (
        <RouteSkeleton variant="document" />
      ) : (
        <Notice>
          {answer.status === 'failed' ? (
            <LoadFailure
              size="panel"
              title={t('summaryEmails.unsubscribe.failed')}
              onRetry={() => follow(token)}
            />
          ) : answer.status === 'off' ? (
            <StateNotice
              size="page"
              title={t(`summaryEmails.unsubscribe.off.${answer.kind}`)}
              description={t('summaryEmails.unsubscribe.backOn')}
              actions={settings}
            />
          ) : (
            <StateNotice
              size="page"
              title={t('summaryEmails.unsubscribe.unknown.title')}
              description={t('summaryEmails.unsubscribe.unknown.description')}
              actions={settings}
            />
          )}
        </Notice>
      )}
    </>
  )
}

const Notice = styled.div`
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: var(--ui-space-5);
`
