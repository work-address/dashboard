import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { SummaryPeriod } from '@/service/summary-period'

const at = (instant: string) => new Date(instant)

/**
 * The days a summary covers (docs/summary-emails.md, "When it is sent"):
 * they are the owner's days, in the time zone the owner chose, wherever the
 * server's clock is.
 */
@suite()
export class SummaryPeriodTest {
  @test()
  theDailyCoversTheDayBeforeOnTheOwnersCalendar() {
    expect(
      SummaryPeriod.yesterday(at('2026-12-02T08:05:00Z'), 'Europe/Lisbon'),
    ).to.deep.equal({
      firstDay: '2026-12-01',
      lastDay: '2026-12-01',
      timeZone: 'Europe/Lisbon',
    })
  }

  @test()
  anOwnerFarFromTheServerHasTheirOwnYesterday() {
    // One instant, three calendars: it is already 3 December on Kiritimati
    // (UTC+14) and still 1 December in Pago Pago (UTC-11).
    const now = at('2026-12-02T10:30:00Z')
    const yesterday = (timeZone: string) =>
      SummaryPeriod.yesterday(now, timeZone).firstDay

    expect(yesterday('Pacific/Kiritimati')).to.equal('2026-12-02')
    expect(yesterday('UTC')).to.equal('2026-12-01')
    expect(yesterday('Pacific/Pago_Pago')).to.equal('2026-11-30')
  }

  @test()
  aDayTheClocksChangeIsStillOneDay() {
    const yesterday = (now: string, timeZone: string) =>
      SummaryPeriod.yesterday(at(now), timeZone).firstDay

    // Lisbon's 25 October 2026 is 25 hours long. Late that evening the day
    // before is the 24th, though 24 hours earlier it was already the 25th.
    expect(yesterday('2026-10-25T23:30:00Z', 'Europe/Lisbon')).to.equal(
      '2026-10-24',
    )
    // And half an hour into the 26th, yesterday is that long day.
    expect(yesterday('2026-10-26T00:30:00Z', 'Europe/Lisbon')).to.equal(
      '2026-10-25',
    )
    // New York's 8 March 2026 is 23 hours long.
    expect(yesterday('2026-03-09T04:30:00Z', 'America/New_York')).to.equal(
      '2026-03-08',
    )
    expect(yesterday('2026-03-09T03:30:00Z', 'America/New_York')).to.equal(
      '2026-03-07',
    )
    // The year and the month turn over too.
    expect(yesterday('2027-01-01T00:10:00Z', 'UTC')).to.equal('2026-12-31')
    expect(yesterday('2028-03-01T12:00:00Z', 'UTC')).to.equal('2028-02-29')
  }

  @test()
  aPeriodEndsWhereTheDayAfterItsLastBegins() {
    expect(
      SummaryPeriod.span({
        firstDay: '2026-12-01',
        lastDay: '2026-12-01',
        timeZone: 'Europe/Lisbon',
      }),
    ).to.deep.equal({
      from: '2026-12-01',
      to: '2026-12-02',
      timeZone: 'Europe/Lisbon',
    })
    expect(
      SummaryPeriod.span({
        firstDay: '2026-12-28',
        lastDay: '2027-01-03',
        timeZone: 'Asia/Tokyo',
      }),
    ).to.include({ from: '2026-12-28', to: '2027-01-04' })
  }

  @test()
  onlyStandardTimeZoneNamesAreTaken() {
    for (const timeZone of [
      'Europe/Lisbon',
      'America/Argentina/Buenos_Aires',
      'Asia/Kolkata',
      'UTC',
    ]) {
      expect(SummaryPeriod.isTimeZone(timeZone), timeZone).to.equal(true)
    }

    for (const timeZone of [
      '',
      'Lisbon',
      'Europe/Atlantis',
      '+01:00',
      'UTC+1',
      "Europe/Lisbon'; DROP TABLE time; --",
    ]) {
      expect(SummaryPeriod.isTimeZone(timeZone), timeZone).to.equal(false)
    }
  }
}
