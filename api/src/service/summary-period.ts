import { zonedParts } from '@work-address/statistics-core'
import moment from 'moment-timezone'

import { ISummaryPeriod } from '@/model/summary-email'

const DAY_MS = 86_400_000

/**
 * The days a summary email covers (docs/summary-emails.md, "When it is
 * sent"): closed calendar periods on the owner's calendar. Days are counted
 * as dates, never as hours, so a day the clocks change is still one day.
 */
export class SummaryPeriod {
  /** The day before `now` in this time zone: what a daily summary covers. */
  public static yesterday(now: Date, timeZone: string): ISummaryPeriod {
    const day = SummaryPeriod.shift(zonedParts(now, timeZone).day, -1)

    return { firstDay: day, lastDay: day, timeZone }
  }

  /**
   * A period as statistics read one: `to` is the day after the last, the
   * first instant the period no longer holds.
   */
  public static span(period: ISummaryPeriod): {
    from: string
    to: string
    timeZone: string
  } {
    return {
      from: period.firstDay,
      to: SummaryPeriod.shift(period.lastDay, 1),
      timeZone: period.timeZone,
    }
  }

  /**
   * Whether this is a time zone's standard name, such as `Europe/Lisbon`:
   * one both the statistics and the dates in an email can be told in.
   */
  public static isTimeZone(value: unknown): value is string {
    if (typeof value !== 'string' || !moment.tz.zone(value)) return false

    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value })

      return true
    } catch {
      return false
    }
  }

  /** A calendar day moved by whole days. */
  private static shift(day: string, days: number): string {
    return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
      .toISOString()
      .slice(0, 10)
  }
}
