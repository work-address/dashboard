import { zonedParts } from '@work-address/statistics-core'
import moment from 'moment-timezone'

import { ISummaryPeriod } from '@/model/summary-email'

const DAY_MS = 86_400_000

/** A summary and the moment it is due. */
export interface ISummaryDue {
  period: ISummaryPeriod
  /** 8:00 in the period's time zone, the morning after its last day. */
  dueAt: Date
}

/**
 * When a summary email leaves (docs/summary-emails.md, "When it is sent"):
 * at 8:00 in its owner's time zone on the morning after its period ends.
 *
 * A daily that cannot go out on time may still go until the next one is
 * due, which is a day later: 23 or 25 hours on a day the clocks change. So
 * at any moment exactly one daily is in its send window, and a server that
 * was down for days sends that one on its return.
 */
export class SummarySchedule {
  /** The hour a summary leaves, on its owner's clock. */
  public static readonly HOUR = 8

  /** The daily that is in its send window at `now`. */
  public static daily(now: Date, timeZone: string): ISummaryDue {
    const today = zonedParts(now, timeZone).day
    const dueToday = SummarySchedule.dueOn(today, timeZone)
    // Before 8:00 the latest daily due is the one of the morning before.
    const dueDay =
      now.getTime() >= dueToday.getTime()
        ? today
        : SummarySchedule.shift(today, -1)
    const day = SummarySchedule.shift(dueDay, -1)

    return {
      period: { firstDay: day, lastDay: day, timeZone },
      dueAt: SummarySchedule.dueOn(dueDay, timeZone),
    }
  }

  /** The daily that was due the morning before this one. */
  public static before({ period }: ISummaryDue): ISummaryDue {
    const day = SummarySchedule.shift(period.firstDay, -1)

    return {
      period: { firstDay: day, lastDay: day, timeZone: period.timeZone },
      dueAt: SummarySchedule.dueOn(period.firstDay, period.timeZone),
    }
  }

  /** 8:00 on a calendar day, on the clock of a time zone. */
  private static dueOn(day: string, timeZone: string): Date {
    return moment
      .tz(day, 'YYYY-MM-DD', true, timeZone)
      .hour(SummarySchedule.HOUR)
      .toDate()
  }

  /** A calendar day moved by whole days. */
  private static shift(day: string, days: number): string {
    return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
      .toISOString()
      .slice(0, 10)
  }
}
