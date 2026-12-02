import { Skeleton } from '@radix-ui/themes'
import { useUnit } from 'effector-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'

import {
  $summaryEdits,
  $summaryEmailState,
  $summaryEmailStateFailed,
  $summarySaving,
  $summaryTestPending,
  canTickSummary,
  getBrowserTimeZone,
  getBrowserZoneHint,
  getSummaryBlockText,
  getSummaryForm,
  getSummaryLeaveTime,
  getSummaryStatus,
  getSummaryStatusText,
  getTimeZoneOptions,
  SummaryEmailGate,
  summaryEmailStateRetried,
  summaryKindToggled,
  summaryTestRequested,
  summaryTimeZoneChanged,
} from '../../model'

import {
  Button,
  Checkbox,
  LoadFailure,
  SectionTitle,
  Select,
  WorkspaceSheet,
} from '@/shared'

const TIME_ZONE_ID = 'summary-emails-time-zone'

/**
 * The Email summaries tab of Settings: where the account's summaries go,
 * which kinds are ticked, the time zone their mornings are in, what became
 * of the latest ones, and a button that sends a test one. The page's own
 * Save button saves the ticks and the zone.
 */
export const SummaryEmailSettings = () => {
  const { t, i18n } = useTranslation()

  const {
    state,
    edits,
    failed,
    sending,
    saving,
    retry,
    sendTest,
    toggleKind,
    changeTimeZone,
  } = useUnit({
    state: $summaryEmailState,
    edits: $summaryEdits,
    failed: $summaryEmailStateFailed,
    sending: $summaryTestPending,
    saving: $summarySaving,
    retry: summaryEmailStateRetried,
    sendTest: summaryTestRequested,
    toggleKind: summaryKindToggled,
    changeTimeZone: summaryTimeZoneChanged,
  })

  const browserTimeZone = getBrowserTimeZone()
  const form = state ? getSummaryForm(state, edits, browserTimeZone) : null
  const fieldTimeZone = form?.timeZone ?? browserTimeZone
  const timeZones = useMemo(
    () =>
      getTimeZoneOptions(Intl.supportedValuesOf('timeZone'), new Date(), [
        fieldTimeZone,
        browserTimeZone,
      ]),
    [fieldTimeZone, browserTimeZone],
  )

  const blocked = state
    ? getSummaryBlockText(state, t('settings.tabs.profile'))
    : null
  const browserZone = form
    ? getBrowserZoneHint(form.timeZone, browserTimeZone)
    : null
  // A sent day is told on the calendar the summaries are sent by.
  const storedTimeZone = state?.timeZone ?? browserTimeZone
  const statuses = (state?.kinds ?? [])
    .map((kindState) => ({
      kind: kindState.kind,
      lines: getSummaryStatus(kindState).map((status) =>
        getSummaryStatusText(status, i18n.language, storedTimeZone),
      ),
    }))
    .filter(({ lines }) => lines.length > 0)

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
            <Facts>
              <Label>{t('summaryEmails.sentTo')}</Label>
              <Value>
                <Skeleton loading={!state}>
                  {state?.email ?? 'name@example.com'}
                </Skeleton>
              </Value>
            </Facts>
          )}
          <Kinds>
            {(state?.kinds ?? []).map(({ kind }) => {
              const id = `summary-emails-${kind}`

              return (
                <Kind key={kind}>
                  <Checkbox
                    id={id}
                    checked={form?.kinds.includes(kind) ?? false}
                    disabled={!state || saving || !canTickSummary(state, kind)}
                    aria-describedby={`${id}-hint`}
                    onCheckedChange={(checked) =>
                      toggleKind({ kind, ticked: checked === true })
                    }
                  />
                  <KindLabel htmlFor={id}>
                    {t(`summaryEmails.kinds.${kind}.label`)}
                  </KindLabel>
                  <KindHint id={`${id}-hint`}>
                    {t(`summaryEmails.kinds.${kind}.hint`)}
                  </KindHint>
                </Kind>
              )
            })}
            {blocked && (
              <Reason role="status">{t(blocked.key, blocked.values)}</Reason>
            )}
          </Kinds>
          <TimeZone>
            <Select
              label={t('summaryEmails.timeZone.label')}
              options={timeZones}
              value={fieldTimeZone}
              searchPlaceholder={t('summaryEmails.timeZone.search')}
              inputProps={{ id: TIME_ZONE_ID, disabled: !state || saving }}
              onChange={(next) => {
                if (typeof next === 'string' && next) {
                  changeTimeZone(next)
                }
              }}
            />
            {browserZone && (
              <Note>
                {t('summaryEmails.timeZone.browser', { zone: browserZone })}{' '}
                <UseZone
                  type="button"
                  disabled={saving}
                  onClick={() => changeTimeZone(browserZone)}
                >
                  {t('summaryEmails.timeZone.use', { zone: browserZone })}
                </UseZone>
              </Note>
            )}
            <Note>
              {t('summaryEmails.timeZone.leaveAt', {
                time: getSummaryLeaveTime(i18n.language),
              })}
            </Note>
            <Note>{t('summaryEmails.timeZone.nothing')}</Note>
          </TimeZone>
          {statuses.length > 0 && (
            <Facts>
              {statuses.map(({ kind, lines }) => (
                <Status key={kind}>
                  <Label>{t(`summaryEmails.kinds.${kind}.short`)}</Label>
                  <StatusValue>
                    {lines.map(({ key, values }) => (
                      <span key={key}>{t(key, values)}</span>
                    ))}
                  </StatusValue>
                </Status>
              ))}
            </Facts>
          )}
          <Actions>
            <Button
              variant="outline"
              color="neutral"
              disabled={!state || state.blockedBy !== null}
              loading={sending}
              onClick={() =>
                sendTest({ language: i18n.language, browserTimeZone })
              }
            >
              {t('summaryEmails.test.action')}
            </Button>
            <Note>{t('summaryEmails.test.hint')}</Note>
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

/* A label beside what it names, and above it where a phone has no room. */
const Facts = styled.dl`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  gap: var(--ui-space-1) var(--ui-space-4);
  margin: 0;

  ${(p) => p.theme.breakpoints.down('md')} {
    grid-template-columns: minmax(0, 1fr);
  }
`

/* One kind's line in the list above: its two cells sit on the list's grid. */
const Status = styled.div`
  display: contents;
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

const StatusValue = styled.dd`
  display: grid;
  gap: var(--ui-space-1);
  margin: 0;
  color: var(--ui-text);
  font-size: var(--ui-body-size);
`

const Kinds = styled.div`
  display: grid;
  gap: var(--ui-space-3);
`

/* The box, what it switches on, and when that is sent; on a phone the last
   goes under the label. */
const Kind = styled.div`
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  align-items: center;
  gap: var(--ui-space-1) var(--ui-space-3);

  ${(p) => p.theme.breakpoints.down('md')} {
    grid-template-columns: auto minmax(0, 1fr);
  }
`

const KindLabel = styled.label`
  color: var(--ui-ink);
  font-size: var(--ui-body-size);
  font-weight: var(--ui-weight-medium);
  cursor: pointer;
`

const KindHint = styled.span`
  color: var(--ui-muted);
  font-size: var(--ui-meta-size);

  ${(p) => p.theme.breakpoints.down('md')} {
    grid-column: 2;
  }
`

const Reason = styled.p`
  margin: 0;
  color: var(--ui-text);
  font-size: var(--ui-body-size);
`

const TimeZone = styled.div`
  display: grid;
  gap: var(--ui-space-2);
  max-width: 420px;
`

const Note = styled.p`
  margin: 0;
  color: var(--ui-muted);
  font-size: var(--ui-meta-size);
`

/* A link in the note's own line: it fills the field, and saves nothing. */
const UseZone = styled.button`
  padding: 0;
  border: 0;
  background: none;
  color: var(--ui-blue);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;

  &:focus-visible {
    outline: var(--ui-focus-width, 2px) solid var(--ui-blue);
    outline-offset: var(--ui-focus-offset, 2px);
  }

  &:disabled {
    color: var(--ui-muted);
    cursor: not-allowed;
  }
`

const Actions = styled.div`
  display: grid;
  justify-items: start;
  gap: var(--ui-space-2);
`
