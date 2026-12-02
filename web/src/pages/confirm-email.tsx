import { useUnit } from 'effector-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import styled from 'styled-components'

import {
  $summaryConfirm,
  getSummaryLinkToken,
  summaryConfirmRequested,
} from '@/features/summary-email'
import { routes } from '@/routes'
import { Button, LoadFailure, PageHelmet, StateNotice } from '@/shared'

/**
 * Where a confirmation email's button leads, for whoever has the email. The
 * address is confirmed only when this page's own button is pressed: mail
 * scanners open links on their own, and press nothing.
 */
export default function ConfirmEmailPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  // Read once, then taken out of the address bar and the tab's history.
  const [token] = useState(() => getSummaryLinkToken(location.hash))

  const { answer, confirm } = useUnit({
    answer: $summaryConfirm,
    confirm: summaryConfirmRequested,
  })

  useEffect(() => {
    navigate(routes.confirmEmail.build(), { replace: true })
  }, [navigate])

  const settings = (
    <Link to={routes.settings.build({ tab: 'emails' })}>
      <Button variant="outline" color="neutral">
        {t('summaryEmails.unsubscribe.settings')}
      </Button>
    </Link>
  )

  return (
    <>
      <PageHelmet title={t('summaryEmails.confirm.page.title')} />
      <Notice>
        {answer === 'failed' ? (
          <LoadFailure
            size="panel"
            title={t('summaryEmails.confirm.page.failed')}
            onRetry={() => confirm(token)}
          />
        ) : answer === 'confirmed' ? (
          <StateNotice
            size="page"
            title={t('summaryEmails.confirm.page.done.title')}
            description={t('summaryEmails.confirm.page.done.description')}
            actions={settings}
          />
        ) : answer === 'unknown' || !token ? (
          <StateNotice
            size="page"
            title={t('summaryEmails.confirm.page.unknown.title')}
            description={t('summaryEmails.confirm.page.unknown.description')}
            actions={settings}
          />
        ) : (
          <StateNotice
            size="page"
            title={t('summaryEmails.confirm.page.title')}
            description={t('summaryEmails.confirm.page.description')}
            actions={
              <Button
                loading={answer === 'working'}
                onClick={() => confirm(token)}
              >
                {t('summaryEmails.confirm.page.button')}
              </Button>
            }
          />
        )}
      </Notice>
    </>
  )
}

const Notice = styled.div`
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: var(--ui-space-5);
`
