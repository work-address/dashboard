import { zonedParts } from '@work-address/statistics-core'
import moment from 'moment-timezone'

import { ISummaryPeriod, SummaryKind } from '@/model/summary-email'

const DAY_MS = 86_400_000

/** A summary and the moment it is due. */
export interface ISummaryDue {
  period: ISummaryPeriod
  /** 8:00 in the period's time zone, the morning after its last day. */
  dueAt: Date
  /** While it may still go if it could not go on time: up to this moment. */
  until: Date
}

/**
 * When a summary email leaves (docs/summary-emails.md, "When it is sent"):
 * at 8:00 in its owner's time zone on the morning after its period ends. A
 * daily covers the day before, a weekly Monday to Sunday and leaves on
 * Monday, a monthly the calendar month before and leaves on the 1st.
 *
 * One that cannot go out on time may still go for a while: a daily until
 * the next one is due, which is 23 or 25 hours on a day the clocks change,
 * a weekly or a monthly for three mornings. A server that was down for days
 * sends the one that is still in its time on its return, and no other.
 */
export class SummarySchedule {
  /** The hour a summary leaves, on its owner's clock. */
  public static readonly HOUR = 8

  /** How many days after it is due each kind may still be sent. */
  private static readonly LATE_DAYS: Record<SummaryKind, number> = {
    daily: 1,
    weekly: 3,
    monthly: 3,
  }

  /**
   * Whether a kind covers a whole calendar month, which only a plan that
   * keeps a month of history can show ("Plans").
   */
  public static spansMonth(kind: SummaryKind): boolean {
    return kind === 'monthly'
  }

  /** The latest summary of a kind that has come due at `now`. */
  public static latest(
    kind: SummaryKind,
    now: Date,
    timeZone: string,
  ): ISummaryDue {
    const today = zonedParts(now, timeZone).day
    // Before 8:00 the latest morning that has come is yesterday's.
    const morning =
      now.getTime() >= SummarySchedule.dueOn(today, timeZone).getTime()
        ? today
        : SummarySchedule.shift(today, -1)

    return SummarySchedule.sentOn(
      kind,
      SummarySchedule.sendDay(kind, morning),
      timeZone,
    )
  }

  /** The summary of the same kind that was due before this one. */
  public static before(
    kind: SummaryKind,
    { period }: ISummaryDue,
  ): ISummaryDue {
    // This one was sent the day after its last; the one before on the
    // latest sending day up to that last day.
    return SummarySchedule.sentOn(
      kind,
      SummarySchedule.sendDay(kind, period.lastDay),
      period.timeZone,
    )
  }

  /**
   * The first day of the earliest summary of a kind that a run at `now`
   * looks at, whatever its owner's time zone: the one before the latest.
   * A run needs what is on record from this day on, and nothing older.
   *
   * No owner's morning is more than a day from the same morning in UTC, so
   * the latest summary due in UTC two days ago is no later than anyone's
   * latest now; the one before it is no later than anyone's one before.
   */
  public static earliestLookedAt(kind: SummaryKind, now: Date): string {
    const earlier = new Date(now.getTime() - 2 * DAY_MS)

    return SummarySchedule.before(
      kind,
      SummarySchedule.latest(kind, earlier, 'UTC'),
    ).period.firstDay
  }

  /** The latest day, this one or before it, that a kind is sent on. */
  private static sendDay(kind: SummaryKind, day: string): string {
    if (kind === 'monthly') return `${day.slice(0, 8)}01`
    if (kind === 'daily') return day

    // Sunday is 0: Monday is one day back from Tuesday, six from Sunday.
    const sinceMonday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7

    return SummarySchedule.shift(day, -sinceMonday)
  }

  /** The summary of a kind that is sent on one of its sending days. */
  private static sentOn(
    kind: SummaryKind,
    sendDay: string,
    timeZone: string,
  ): ISummaryDue {
    const lastDay = SummarySchedule.shift(sendDay, -1)
    const firstDay =
      kind === 'daily'
        ? lastDay
        : kind === 'weekly'
          ? SummarySchedule.shift(sendDay, -7)
          : `${lastDay.slice(0, 8)}01`

    return {
      period: { firstDay, lastDay, timeZone },
      dueAt: SummarySchedule.dueOn(sendDay, timeZone),
      until: SummarySchedule.dueOn(
        SummarySchedule.shift(sendDay, SummarySchedule.LATE_DAYS[kind]),
        timeZone,
      ),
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
