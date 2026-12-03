import { useUnit } from 'effector-react'
import { useTranslation } from 'react-i18next'

import {
  $premiumBannerCollapsed,
  togglePremiumBanner,
} from '../../model/premium-banner'

import { PremiumMessage } from './premium-message'

import { $plan } from '@/entities/profile'
import { FREE_RETENTION_DAYS, premiumFreeUntilText } from '@/shared'

export const DashboardPremiumBanner = () => {
  const { t, i18n } = useTranslation()
  const { plan, collapsed, toggleCollapsed } = useUnit({
    plan: $plan,
    collapsed: $premiumBannerCollapsed,
    toggleCollapsed: togglePremiumBanner,
  })

  if (plan !== 'free') {
    return null
  }

  // Dismissing hides the promo for good; the header carries a NoPremiumBadge
  // as the persistent status indicator, so nothing is lost by collapsing it.
  if (collapsed) {
    return null
  }

  const freeUntil = premiumFreeUntilText(i18n.language)

  return (
    <PremiumMessage
      title={t('dashboard.premiumBanner.title')}
      description={
        freeUntil
          ? t('dashboard.premiumBanner.descriptionFreeUntil', {
              days: FREE_RETENTION_DAYS,
              date: freeUntil,
            })
          : t('dashboard.premiumBanner.description', {
              days: FREE_RETENTION_DAYS,
            })
      }
      cta={t('dashboard.premiumBanner.cta')}
      dismissHint={t('dashboard.premiumBanner.dismissHint')}
      onDismiss={toggleCollapsed}
    />
  )
}
