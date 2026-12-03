import { useUnit } from 'effector-react'
import { useTranslation } from 'react-i18next'

import {
  $premiumPriceNoticeDismissed,
  dismissPremiumPriceNotice,
} from '../../model/premium-banner'

import { PremiumMessage } from './premium-message'

import { $plan } from '@/entities/profile'
import { premiumFreeUntilText } from '@/shared'

/**
 * Tells an owner who has Premium for nothing that it becomes paid, and when.
 * Gone by itself on that day. Never on a self-hosted server, which has no
 * billing and charges nobody.
 */
export const DashboardPremiumPriceNotice = () => {
  const { t, i18n } = useTranslation()
  const { plan, dismissed, dismiss } = useUnit({
    plan: $plan,
    dismissed: $premiumPriceNoticeDismissed,
    dismiss: dismissPremiumPriceNotice,
  })
  const freeUntil = premiumFreeUntilText(i18n.language)

  if (plan !== 'premium' || !freeUntil || dismissed) {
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
