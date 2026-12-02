import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { SummaryKind } from '@/model/summary-email'
import { ISummaryDue, SummarySchedule } from '@/service/summary-schedule'

const at = (instant: string) => new Date(instant)

/** The daily in its send window at an instant, as `day due-instant`. */
const daily = (now: string, timeZone: string) => {
  const { period, dueAt } = SummarySchedule.latest('daily', at(now), timeZone)

  expect(period.lastDay).to.equal(period.firstDay)
  expect(period.timeZone).to.equal(timeZone)

  return `${period.firstDay} due ${dueAt.toISOString()}`
}

/** A summary as `first..last due instant until instant`. */
const told = ({ period, dueAt, until }: ISummaryDue) =>
  `${period.firstDay}..${period.lastDay} due ${dueAt.toISOString()} until ${until.toISOString()}`

/** The latest summary of a kind that has come due at an instant. */
const latest = (kind: SummaryKind, now: string, timeZone = 'Europe/Lisbon') =>
  told(SummarySchedule.latest(kind, at(now), timeZone))

/**
 * When a summary leaves (docs/summary-emails.md, "When it is sent"): at 8:00
 * in the owner's time zone on the morning after its period, and for a day
 * after that if it could not go on time.
 */
@suite()
export class SummaryScheduleTest {
  @test()
  aDailyIsDueAtEightTheMorningAfterItsDay() {
    // Lisbon is on UTC in December. At 8:00 on the 2nd, the 1st is due.
    expect(daily('2026-12-02T08:00:00Z', 'Europe/Lisbon')).to.equal(
      '2026-12-01 due 2026-12-02T08:00:00.000Z',
    )
    expect(daily('2026-12-02T08:09:59Z', 'Europe/Lisbon')).to.equal(
      '2026-12-01 due 2026-12-02T08:00:00.000Z',
    )
    // A minute before, it is not: the day before that still is, late.
    expect(daily('2026-12-02T07:59:59Z', 'Europe/Lisbon')).to.equal(
      '2026-11-30 due 2026-12-01T08:00:00.000Z',
    )
    // And it stays the one to send until the next is due.
    expect(daily('2026-12-03T07:59:59Z', 'Europe/Lisbon')).to.equal(
      '2026-12-01 due 2026-12-02T08:00:00.000Z',
    )
    expect(daily('2026-12-03T08:00:00Z', 'Europe/Lisbon')).to.equal(
      '2026-12-02 due 2026-12-03T08:00:00.000Z',
    )
  }

  @test()
  eightIsEightOnTheOwnersClockWhereverTheServerIs() {
    // One instant: 10:30 UTC on 2 December.
    const now = '2026-12-02T10:30:00Z'

    // Kiritimati, UTC+14: half past midnight on the 3rd, so the 2nd is not
    // due before 8:00 there, which is 18:00 UTC.
    expect(daily(now, 'Pacific/Kiritimati')).to.equal(
      '2026-12-01 due 2026-12-01T18:00:00.000Z',
    )
    expect(daily('2026-12-02T18:00:00Z', 'Pacific/Kiritimati')).to.equal(
      '2026-12-02 due 2026-12-02T18:00:00.000Z',
    )
    // Pago Pago, UTC-11: half past eleven at night on the 1st.
    expect(daily(now, 'Pacific/Pago_Pago')).to.equal(
      '2026-11-30 due 2026-12-01T19:00:00.000Z',
    )
    // Tokyo, UTC+9: 19:30 on the 2nd.
    expect(daily(now, 'Asia/Tokyo')).to.equal(
      '2026-12-01 due 2026-12-01T23:00:00.000Z',
    )
    // Kolkata, UTC+5:30: 8:00 there is half past two in UTC.
    expect(daily('2026-12-02T02:30:00Z', 'Asia/Kolkata')).to.equal(
      '2026-12-01 due 2026-12-02T02:30:00.000Z',
    )
  }

  @test()
  aDayTheClocksChangeMovesEightWithThem() {
    // Lisbon's clocks go back on 25 October 2026, in the night: 8:00 is
    // 7:00 UTC up to the 24th and 8:00 UTC from the 25th. The daily due on
    // the 24th has 25 hours before the next one.
    expect(daily('2026-10-24T07:00:00Z', 'Europe/Lisbon')).to.equal(
      '2026-10-23 due 2026-10-24T07:00:00.000Z',
    )
    expect(daily('2026-10-25T07:59:59Z', 'Europe/Lisbon')).to.equal(
      '2026-10-23 due 2026-10-24T07:00:00.000Z',
    )
    expect(daily('2026-10-25T08:00:00Z', 'Europe/Lisbon')).to.equal(
      '2026-10-24 due 2026-10-25T08:00:00.000Z',
    )
    // And forward on 29 March 2026: 8:00 moves from 8:00 UTC to 7:00 UTC.
    expect(daily('2026-03-29T07:00:00Z', 'Europe/Lisbon')).to.equal(
      '2026-03-28 due 2026-03-29T07:00:00.000Z',
    )
    expect(daily('2026-03-28T08:00:00Z', 'Europe/Lisbon')).to.equal(
      '2026-03-27 due 2026-03-28T08:00:00.000Z',
    )
  }

  @test()
  theOneBeforeIsTheDayBefore() {
    const current = SummarySchedule.latest(
      'daily',
      at('2026-12-02T08:05:00Z'),
      'Europe/Lisbon',
    )
    const before = SummarySchedule.before('daily', current)

    expect(before.period.firstDay).to.equal('2026-11-30')
    expect(before.dueAt.toISOString()).to.equal('2026-12-01T08:00:00.000Z')
    // Across the clock change too.
    expect(
      SummarySchedule.before(
        'daily',
        SummarySchedule.latest(
          'daily',
          at('2026-10-26T09:00:00Z'),
          'Europe/Lisbon',
        ),
      ).dueAt.toISOString(),
    ).to.equal('2026-10-25T08:00:00.000Z')
  }

  @test()
  aDailyMayBeLateUntilTheNextIsDue() {
    expect(latest('daily', '2026-12-02T08:00:00Z')).to.equal(
      '2026-12-01..2026-12-01 due 2026-12-02T08:00:00.000Z until 2026-12-03T08:00:00.000Z',
    )
  }

  @test()
  aWeeklyCoversMondayToSundayAndIsDueOnMondayAtEight() {
    // 30 November 2026 is a Monday. Lisbon is on UTC in winter.
    expect(latest('weekly', '2026-11-30T08:00:00Z')).to.equal(
      '2026-11-23..2026-11-29 due 2026-11-30T08:00:00.000Z until 2026-12-03T08:00:00.000Z',
    )
    // A second before, the latest one is the week before's, long out of
    // its three days.
    expect(latest('weekly', '2026-11-30T07:59:59Z')).to.equal(
      '2026-11-16..2026-11-22 due 2026-11-23T08:00:00.000Z until 2026-11-26T08:00:00.000Z',
    )
    // It stays the latest all week, through Sunday night.
    expect(latest('weekly', '2026-12-06T23:59:59Z')).to.equal(
      '2026-11-23..2026-11-29 due 2026-11-30T08:00:00.000Z until 2026-12-03T08:00:00.000Z',
    )
    // Monday is Monday on the owner's calendar: 8:00 in Tokyo on Monday
    // the 30th is 23:00 UTC on Sunday.
    expect(latest('weekly', '2026-11-29T23:00:00Z', 'Asia/Tokyo')).to.equal(
      '2026-11-23..2026-11-29 due 2026-11-29T23:00:00.000Z until 2026-12-02T23:00:00.000Z',
    )
    // A week that runs over a month's end and a year's.
    expect(latest('weekly', '2027-01-04T09:00:00Z')).to.equal(
      '2026-12-28..2027-01-03 due 2027-01-04T08:00:00.000Z until 2027-01-07T08:00:00.000Z',
    )
  }

  @test()
  aMonthlyCoversTheCalendarMonthBeforeAndIsDueOnTheFirstAtEight() {
    expect(latest('monthly', '2026-12-01T08:00:00Z')).to.equal(
      '2026-11-01..2026-11-30 due 2026-12-01T08:00:00.000Z until 2026-12-04T08:00:00.000Z',
    )
    expect(latest('monthly', '2026-12-01T07:59:59Z')).to.equal(
      '2026-10-01..2026-10-31 due 2026-11-01T08:00:00.000Z until 2026-11-04T08:00:00.000Z',
    )
    // The latest all month.
    expect(latest('monthly', '2026-12-31T23:59:59Z')).to.equal(
      '2026-11-01..2026-11-30 due 2026-12-01T08:00:00.000Z until 2026-12-04T08:00:00.000Z',
    )
    // December, from the other side of the year.
    expect(latest('monthly', '2027-01-01T10:00:00Z')).to.equal(
      '2026-12-01..2026-12-31 due 2027-01-01T08:00:00.000Z until 2027-01-04T08:00:00.000Z',
    )
    // February, short and in a leap year.
    expect(latest('monthly', '2027-03-01T10:00:00Z')).to.equal(
      '2027-02-01..2027-02-28 due 2027-03-01T08:00:00.000Z until 2027-03-04T08:00:00.000Z',
    )
    expect(latest('monthly', '2028-03-01T10:00:00Z')).to.equal(
      '2028-02-01..2028-02-29 due 2028-03-01T08:00:00.000Z until 2028-03-04T08:00:00.000Z',
    )
    // The 1st on the owner's calendar: in Tokyo it comes at 15:00 UTC on
    // the last day of the month, and its 8:00 at 23:00 UTC.
    expect(latest('monthly', '2026-11-30T23:00:00Z', 'Asia/Tokyo')).to.equal(
      '2026-11-01..2026-11-30 due 2026-11-30T23:00:00.000Z until 2026-12-03T23:00:00.000Z',
    )
  }

  @test()
  threeDaysLateAreThreeMorningsOnTheOwnersClock() {
    // New York's clocks go back on Sunday 2 November 2025: 8:00 is 12:00
    // UTC on the 1st and 13:00 UTC on the 4th.
    expect(
      latest('monthly', '2025-11-01T12:00:00Z', 'America/New_York'),
    ).to.equal(
      '2025-10-01..2025-10-31 due 2025-11-01T12:00:00.000Z until 2025-11-04T13:00:00.000Z',
    )
  }

  @test()
  onTheRecordsMondayAllThreeAreDue() {
    // Monday 1 February 2027: Sunday's daily, the week of 25 to 31 January
    // and the month of January.
    const now = '2027-02-01T08:00:00Z'

    expect(latest('daily', now)).to.include(
      '2027-01-31..2027-01-31 due 2027-02-01T08:00',
    )
    expect(latest('weekly', now)).to.include(
      '2027-01-25..2027-01-31 due 2027-02-01T08:00',
    )
    expect(latest('monthly', now)).to.include(
      '2027-01-01..2027-01-31 due 2027-02-01T08:00',
    )
  }

  @test()
  theOneBeforeAWeeklyOrAMonthlyIsThePeriodBefore() {
    const before = (kind: SummaryKind, now: string) =>
      told(
        SummarySchedule.before(
          kind,
          SummarySchedule.latest(kind, at(now), 'Europe/Lisbon'),
        ),
      )

    expect(before('weekly', '2026-11-30T08:00:00Z')).to.equal(
      '2026-11-16..2026-11-22 due 2026-11-23T08:00:00.000Z until 2026-11-26T08:00:00.000Z',
    )
    expect(before('monthly', '2027-03-01T08:00:00Z')).to.equal(
      '2027-01-01..2027-01-31 due 2027-02-01T08:00:00.000Z until 2027-02-04T08:00:00.000Z',
    )
  }

  /**
   * A run reads what is on record from one day on. That day has to reach
   * the summary before the latest for every owner, wherever they are.
   */
  @test()
  aRunLooksBackAsFarAsTheSummaryBeforeTheLatestInEveryTimeZone() {
    const zones = [
      'Pacific/Kiritimati',
      'Asia/Tokyo',
      'Asia/Kolkata',
      'Europe/Lisbon',
      'UTC',
      'America/New_York',
      'Pacific/Pago_Pago',
    ]
    const kinds: SummaryKind[] = ['daily', 'weekly', 'monthly']
    // Every three hours over ten weeks that hold a clock change, two month
    // ends and a year's end.
    const from = Date.parse('2026-10-20T00:00:00Z')

    for (let step = 0; step < 70 * 8; step++) {
      const now = new Date(from + step * 3 * 3600000)

      for (const kind of kinds) {
        const earliest = SummarySchedule.earliestLookedAt(kind, now)

        for (const zone of zones) {
          const before = SummarySchedule.before(
            kind,
            SummarySchedule.latest(kind, now, zone),
          )

          expect(
            earliest <= before.period.firstDay,
            `${kind} at ${now.toISOString()} in ${zone}: ${earliest} is after ${before.period.firstDay}`,
          ).to.equal(true)
        }
      }
    }
  }

  @test()
  aRunLooksBackNoFurtherThanItNeeds() {
    const earliest = (kind: SummaryKind, now: string) =>
      SummarySchedule.earliestLookedAt(kind, at(now))

    // On 25 December the latest monthly is November's and the one before
    // is October's.
    expect(earliest('monthly', '2026-12-25T03:00:00Z')).to.equal('2026-10-01')
    // On Sunday 22 November the latest weekly began on the 9th and the one
    // before on the 2nd.
    expect(earliest('weekly', '2026-11-22T12:00:00Z')).to.equal('2026-11-02')
    // Two days of room for the time zones, and no more.
    expect(earliest('daily', '2026-12-02T12:00:00Z')).to.equal('2026-11-28')
    // Just after a month's turn in UTC an owner far to the west is still
    // in the month before, so the day reaches one month further.
    expect(earliest('monthly', '2026-12-01T09:00:00Z')).to.equal('2026-09-01')
  }
}
