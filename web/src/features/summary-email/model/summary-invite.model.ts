import { sample } from 'effector'
import { createGate } from 'effector-react'

import { shouldInviteToSummaries } from './summary-email'

import { summaryEmailStateQuery } from '@/entities/summary-email'

/** Open while the Dashboard's line about summaries could show. */
export const SummaryInviteGate = createGate()

/** Whether the Dashboard says "Get these figures by email". */
export const $summaryInvited = summaryEmailStateQuery.$data.map(
  shouldInviteToSummaries,
)

sample({
  clock: SummaryInviteGate.open,
  target: summaryEmailStateQuery.start,
})
