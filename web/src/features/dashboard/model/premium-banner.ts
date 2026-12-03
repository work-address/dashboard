import { createEvent, createStore, sample } from 'effector'

import type { Store } from 'effector'

const COLLAPSED_KEY = 'dashboard_premium_banner_collapsed'
const PRICE_NOTICE_KEY = 'dashboard_premium_price_notice_dismissed'

const readFlag = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    // Private windows and blocked site data throw on access rather than
    // returning null. A banner that cannot remember being dismissed is a far
    // smaller problem than a dashboard that will not render.
    return false
  }
}

const keepFlag = (clock: Store<boolean>, key: string) => {
  sample({
    clock,
    fn: (on) => {
      try {
        localStorage.setItem(key, on ? '1' : '0')
      } catch {
        // Same reasoning as the read: preference is lost, nothing breaks.
      }

      return on
    },
  })
}

export const togglePremiumBanner = createEvent()

/**
 * Bring the banner back, regardless of current state.
 *
 * Distinct from the toggle because the header badge is a one-way door: it is
 * shown only while the banner is dismissed, so a toggle there would collapse
 * something the user cannot see.
 */
export const showPremiumBanner = createEvent()

/**
 * Whether the premium banner is dismissed.
 *
 * A store rather than component state because two places render from it - the
 * banner on the dashboard and the "No premium" badge in the header - and local
 * state would let them disagree: dismissing the banner would leave the badge
 * unable to bring it back until a reload.
 */
export const $premiumBannerCollapsed = createStore<boolean>(
  readFlag(COLLAPSED_KEY),
)
  .on(togglePremiumBanner, (collapsed) => !collapsed)
  .on(showPremiumBanner, () => false)

keepFlag($premiumBannerCollapsed, COLLAPSED_KEY)

export const dismissPremiumPriceNotice = createEvent()

/** Whether the notice that Premium becomes paid is dismissed, for good. */
export const $premiumPriceNoticeDismissed = createStore<boolean>(
  readFlag(PRICE_NOTICE_KEY),
).on(dismissPremiumPriceNotice, () => true)

keepFlag($premiumPriceNoticeDismissed, PRICE_NOTICE_KEY)
