import { Skeleton } from '@radix-ui/themes'
import { useUnit } from 'effector-react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import {
  $summaryEmailState,
  $summaryEmailStateFailed,
  $summaryTestPending,
  getSummaryBlockText,
  SummaryEmailGate,
  summaryEmailStateRetried,
  summaryTestRequested,
} from '../../model'

import { Button, LoadFailure, SectionTitle, WorkspaceSheet } from '@/shared'

/**
 * The Email summaries tab of Settings: where the account's summaries go, why
 * none can be sent where that is so, and a button that sends a test one. The
 * checkboxes and the time zone come with the timed job.
 */
export const SummaryEmailSettings = () => {
  const { t, i18n } = useTranslation()

  const { state, failed, sending, retry, sendTest } = useUnit({
    state: $summaryEmailState,
    failed: $summaryEmailStateFailed,
    sending: $summaryTestPending,
    retry: summaryEmailStateRetried,
    sendTest: summaryTestRequested,
  })

  const blocked = state
    ? getSummaryBlockText(state, t('settings.tabs.profile'))
    : null

  const onSendTest = () =>
    sendTest({
      language: i18n.language,
      browserTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })

  return (
    <Root aria-busy={(!state && !failed) || undefined}>
      <SummaryEmailGate />
      <Header>
        <SectionTitle>{t('summaryEmails.title')}</SectionTitle>
        <Description>{t('summaryEmails.description')}</Description>
      </Header>
      {failed ? (
        <LoadFailure
          size="section"
          title={t('summaryEmails.loadFailure')}
          onRetry={retry}
        />
      ) : (
        <>
          {/* An account with no email has nowhere to name: the reason below
              says where to add one. */}
          {(!state || state.email) && (
            <Recipient>
              <Label>{t('summaryEmails.sentTo')}</Label>
              <Value>
                <Skeleton loading={!state}>
                  {state?.email ?? 'name@example.com'}
                </Skeleton>
              </Value>
            </Recipient>
          )}
          {blocked && (
            <Reason role="status">{t(blocked.key, blocked.values)}</Reason>
          )}
          <Actions>
            <Button
              variant="outline"
              color="neutral"
              disabled={!state || state.blockedBy !== null}
              loading={sending}
              onClick={onSendTest}
            >
              {t('summaryEmails.test.action')}
            </Button>
            <Hint>{t('summaryEmails.test.hint')}</Hint>
          </Actions>
        </>
      )}
    </Root>
  )
}

const Root = styled(WorkspaceSheet)`
  display: grid;
  gap: var(--ui-section-gap);
`

const Header = styled.div`
  display: grid;
  gap: var(--ui-space-2);
`

const Description = styled.p`
  margin: 0;
  color: var(--ui-muted);
  font-size: var(--ui-body-size);
`

/* The label beside its address, and above it where a phone has no room. */
const Recipient = styled.dl`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  gap: var(--ui-space-1) var(--ui-space-4);
  margin: 0;

  ${(p) => p.theme.breakpoints.down('md')} {
    grid-template-columns: minmax(0, 1fr);
  }
`

const Label = styled.dt`
  color: var(--ui-muted);
  font-size: var(--ui-meta-size);
`

const Value = styled.dd`
  margin: 0;
  color: var(--ui-ink);
  font-size: var(--ui-body-size);
  font-weight: var(--ui-weight-medium);
  overflow-wrap: anywhere;
`

const Reason = styled.p`
  margin: 0;
  color: var(--ui-text);
  font-size: var(--ui-body-size);
`

const Actions = styled.div`
  display: grid;
  justify-items: start;
  gap: var(--ui-space-2);
`

const Hint = styled.p`
  margin: 0;
  color: var(--ui-muted);
  font-size: var(--ui-meta-size);
`
