/** Locales the marketing site publishes billing under. */
const BILLING_LOCALES = new Set(['en', 'es', 'ja', 'ru', 'zh'])

/**
 * Where "Upgrade to Premium" goes.
 *
 * Billing lives on the marketing site, not in the dashboard, so this is an
 * absolute cross-origin URL rather than a route. The path is locale-prefixed;
 * anything the marketing site does not publish falls back to `en` so the link
 * cannot 404 on a language we added to the dashboard first.
 */
export const billingUrl = (language: string | undefined): string => {
  const locale = (language ?? 'en').split('-')[0].toLowerCase()
  const supported = BILLING_LOCALES.has(locale) ? locale : 'en'

  return `https://address.work/${supported}/billing/`
}

/**
 * When Premium stops being free: 1 February 2027, 08:00 UTC, midnight in
 * California. Mirrors `PREMIUM_FREE_UNTIL` in the website's
 * `api/src/model/billing.ts`, where the charging is; here it only decides what
 * the dashboard says, and until when.
 */
export const PREMIUM_FREE_UNTIL = new Date('2027-02-01T08:00:00.000Z')

/**
 * The day Premium stops being free, written out for the reader, or null once it
 * has. In UTC, so that everyone reads the same day as on Billing and in the
 * emails.
 */
export const premiumFreeUntilText = (
  language: string | undefined,
  now: Date = new Date(),
): string | null =>
  now < PREMIUM_FREE_UNTIL
    ? new Intl.DateTimeFormat(language ?? 'en', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(PREMIUM_FREE_UNTIL)
    : null
