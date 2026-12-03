import { useUnit } from 'effector-react'
import { useTranslation } from 'react-i18next'

import {
  $premiumPriceNoticeDismissed,
  dismissPremiumPriceNotice,
} from '../../model/premium-banner'

import { PremiumMessage } from './premium-message'

import { $user } from '@/entities/profile'
import { premiumFreeUntilText } from '@/shared'

/**
 * Tells an owner who has Premium for nothing that it becomes paid, and when.
 * Gone by itself on that day. Only billing sets the premium flag, and a
 * self-hosted server has no billing, so this never appears on one.
 */
export const DashboardPremiumPriceNotice = () => {
  const { t, i18n } = useTranslation()
  const { user, dismissed, dismiss } = useUnit({
    user: $user,
    dismissed: $premiumPriceNoticeDismissed,
    dismiss: dismissPremiumPriceNotice,
  })
  const freeUntil = premiumFreeUntilText(i18n.language)

  if (!user?.premium || !freeUntil || dismissed) {
    return null
  }

  return (
    <PremiumMessage
      title={t('dashboard.premiumPriceNotice.title', { date: freeUntil })}
      description={t('dashboard.premiumPriceNotice.description')}
      cta={t('dashboard.premiumPriceNotice.cta')}
      dismissHint={t('dashboard.premiumPriceNotice.dismissHint')}
      onDismiss={dismiss}
    />
  )
}
