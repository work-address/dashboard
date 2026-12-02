import { useUnit } from 'effector-react'
import { useTranslation } from 'react-i18next'

import { isSummaryFormDirty } from './summary-email'
import {
  $summaryEdits,
  $summaryEmailState,
  $summarySaving,
  summaryEditsDiscarded,
  summarySaveRequested,
} from './summary-email.model'

/** The zone the browser's own clock is on. */
export const getBrowserTimeZone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone

/**
 * The Email summaries tab as the page that holds it sees it: whether it has
 * changes to save, and how to save or drop them. Settings has one Save
 * button for all its tabs.
 */
export const useSummaryEmailDraft = () => {
  const { i18n } = useTranslation()
  const { state, edits, saving, save, discard } = useUnit({
    state: $summaryEmailState,
    edits: $summaryEdits,
    saving: $summarySaving,
    save: summarySaveRequested,
    discard: summaryEditsDiscarded,
  })
  const browserTimeZone = getBrowserTimeZone()

  return {
    dirty: state ? isSummaryFormDirty(state, edits, browserTimeZone) : false,
    saving,
    save: () => save({ language: i18n.language, browserTimeZone }),
    discard,
  }
}
