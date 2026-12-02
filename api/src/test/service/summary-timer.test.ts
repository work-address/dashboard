import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { SummaryTimer } from '@/service/summary-timer'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * The timer inside the API process (docs/summary-emails.md, "The timed
 * job"): it runs the job again and again, one run at a time, whatever a run
 * does.
 */
@suite()
export class SummaryTimerTest {
  @test()
  async itRunsTheJobSoonAfterStartAndThenAtItsInterval() {
    let runs = 0
    const timer = new SummaryTimer(
      async () => {
        runs++
      },
      { firstAfterMs: 5, everyMs: 20 },
    )

    timer.start()
    expect(runs).to.equal(0)
    await wait(15)
    expect(runs).to.equal(1)
    await wait(75)
    expect(runs).to.be.within(3, 5)

    timer.stop()

    const stoppedAt = runs

    await wait(50)
    expect(runs).to.equal(stoppedAt)
  }

  @test()
  async aRunThatIsStillGoingIsNotStartedAgain() {
    let running = 0
    let most = 0
    let runs = 0
    const timer = new SummaryTimer(
      async () => {
        runs++
        running++
        most = Math.max(most, running)
        await wait(45)
        running--
      },
      { firstAfterMs: 0, everyMs: 10 },
    )

    timer.start()
    await wait(120)
    timer.stop()

    expect(most).to.equal(1)
    expect(runs).to.be.within(2, 3)
  }

  @test()
  async aRunThatFailsIsReportedAndTheNextStillRuns() {
    const failures: unknown[] = []
    let runs = 0
    const timer = new SummaryTimer(
      async () => {
        runs++
        if (runs === 1) throw new Error('the database is away')
      },
      {
        firstAfterMs: 0,
        everyMs: 10,
        onError: (error) => failures.push(error),
      },
    )

    timer.start()
    // Starting twice is starting once.
    timer.start()
    await wait(45)
    timer.stop()

    expect(failures).to.have.length(1)
    expect((failures[0] as Error).message).to.equal('the database is away')
    expect(runs).to.be.within(2, 5)
  }
}
