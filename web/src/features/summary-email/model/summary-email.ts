import {
  SUMMARY_LANGUAGES,
  type SummaryEmailState,
  type SummaryLanguage,
  type SummaryTestFailure,
  type SummaryTestRequest,
} from '@/entities/summary-email'

/** Words to show, as a translation key and what goes into it. */
export type SummaryMessage = {
  key: string
  values?: Record<string, string>
}

const BLOCK_KEYS = {
  'mail-not-set-up': 'summaryEmails.blocked.mailNotSetUp',
  'no-project': 'summaryEmails.blocked.noProject',
  'no-email': 'summaryEmails.blocked.noEmail',
  'email-not-confirmed': 'summaryEmails.blocked.emailNotConfirmed',
} as const

const isSummaryLanguage = (value: string): value is SummaryLanguage =>
  (SUMMARY_LANGUAGES as readonly string[]).includes(value)

/**
 * What "Send a test email" asks for: the test in the language the dashboard
 * is showing, about yesterday on the browser's calendar. The tab keeps
 * neither yet.
 */
export const getSummaryTestRequest = (
  shownLanguage: string,
  browserTimeZone?: string,
): SummaryTestRequest => {
  const language = shownLanguage.toLowerCase().split('-')[0]

  return {
    language: isSummaryLanguage(language) ? language : 'en',
    timeZone: browserTimeZone || 'UTC',
  }
}

/**
 * Why no summary can be sent to the account, shown in place of the test
 * button's go-ahead; nothing when one can. `profileTab` is what the tab that
 * holds the profile's email is called.
 */
export const getSummaryBlockText = (
  { email, blockedBy }: SummaryEmailState,
  profileTab: string,
): SummaryMessage | null => {
  if (!blockedBy) {
    return null
  }

  const key = BLOCK_KEYS[blockedBy]

  if (blockedBy === 'no-email') {
    return { key, values: { tab: profileTab } }
  }
  if (blockedBy === 'email-not-confirmed') {
    return { key, values: { email: email ?? '' } }
  }

  return { key }
}

/** A toast, as a model asks for one. */
type SummaryToast = {
  type: 'success' | 'info' | 'error'
  messageKey: string
  values?: Record<string, string>
}

/**
 * What to say once a test email is on its way. The demo answers as the API
 * would and sends nothing, so there it says that instead.
 */
export const getSummaryTestSent = (
  email: string | null,
  demo: boolean,
): SummaryToast =>
  demo
    ? { type: 'info', messageKey: 'summaryEmails.test.demo' }
    : {
        type: 'success',
        messageKey: 'summaryEmails.test.sent',
        values: { email: email ?? '' },
      }

/**
 * What to say when a test email did not go. Nothing where no summary can go
 * to the account: the tab reads its state again and shows why in place.
 */
export const getSummaryTestFailed = (
  failure: SummaryTestFailure,
): SummaryToast | null => {
  if (failure.kind === 'blocked') {
    return null
  }
  if (failure.kind === 'too-soon') {
    return { type: 'error', messageKey: 'summaryEmails.test.tooSoon' }
  }
  if (failure.kind === 'refused') {
    // The mail server's refusal, by its code: whoever set the server up can
    // tell from it which setting to look at.
    return {
      type: 'error',
      messageKey: 'summaryEmails.test.refused',
      values: { reason: failure.reason },
    }
  }

  return { type: 'error', messageKey: 'summaryEmails.test.failed' }
}
