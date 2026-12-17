import type { TFunction } from 'i18next'

/**
 * How a website (a browser domain) reads: `local` is what the tracker records
 * for localhost and addresses on the local network.
 */
export const websiteName = (domain: string, t: TFunction) =>
  domain === 'local' ? t('common.website.local') : domain
