import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { SummarySchedule } from '@/service/summary-schedule'

const at = (instant: string) => new Date(instant)

/** The daily in its send window at an instant, as `day due-instant`. */
const daily = (now: string, timeZone: string) => {
  const { period, dueAt } = SummarySchedule.daily(at(now), timeZone)

  expect(period.lastDay).to.equal(period.firstDay)
  expect(period.timeZone).to.equal(timeZone)

  return `${period.firstDay} due ${dueAt.toISOString()}`
}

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
    const current = SummarySchedule.daily(
      at('2026-12-02T08:05:00Z'),
      'Europe/Lisbon',
    )
    const before = SummarySchedule.before(current)

    expect(before.period.firstDay).to.equal('2026-11-30')
    expect(before.dueAt.toISOString()).to.equal('2026-12-01T08:00:00.000Z')
    // Across the clock change too.
    expect(
      SummarySchedule.before(
        SummarySchedule.daily(at('2026-10-26T09:00:00Z'), 'Europe/Lisbon'),
      ).dueAt.toISOString(),
    ).to.equal('2026-10-25T08:00:00.000Z')
  }
}
