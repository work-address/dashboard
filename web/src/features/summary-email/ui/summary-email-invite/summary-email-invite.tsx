import { useUnit } from 'effector-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import styled from 'styled-components'

import { $summaryInvited, SummaryInviteGate } from '../../model'

import { routes } from '@/routes'

/**
 * The one line that tells an owner summaries exist: under the Dashboard's
 * Team figures, leading to the tab, until a summary is ticked. No banner
 * and no pop-up.
 */
export const SummaryEmailInvite = () => {
  const { t } = useTranslation()
  const invited = useUnit($summaryInvited)

  return (
    <>
      <SummaryInviteGate />
      {invited && (
        <Invite to={routes.settings.build({ tab: 'emails' })}>
          {t('summaryEmails.invite')}
        </Invite>
      )}
    </>
  )
}

const Invite = styled(Link)`
  justify-self: start;
  color: var(--ui-blue);
  font-size: var(--ui-meta-size);
`
