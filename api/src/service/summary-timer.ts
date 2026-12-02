/** How the timer runs: when first, how often, and who hears of a failure. */
export interface ISummaryTimerOptions {
  /** Soon after start, so a server back from an outage catches up at once. */
  firstAfterMs?: number
  everyMs?: number
  onError?: (error: unknown) => void
}

/** A run every ten minutes, so a summary leaves between 8:00 and 8:10. */
const EVERY_MS = 10 * 60_000
const FIRST_AFTER_MS = 30_000

/**
 * The timer inside the API process that runs the summary job
 * (docs/summary-emails.md, "The timed job"). One run at a time in this
 * process: a run that is still going when the next is due is left to
 * finish. Between processes the job keeps its own lock.
 */
export class SummaryTimer {
  private first?: NodeJS.Timeout
  private every?: NodeJS.Timeout
  private running = false

  constructor(
    private readonly run: () => Promise<unknown>,
    private readonly options: ISummaryTimerOptions = {},
  ) {}

  public start(): void {
    if (this.first || this.every) return

    this.first = setTimeout(
      () => this.tick(),
      this.options.firstAfterMs ?? FIRST_AFTER_MS,
    )
    this.every = setInterval(
      () => this.tick(),
      this.options.everyMs ?? EVERY_MS,
    )
    // Neither keeps a process alive that has nothing else to do.
    this.first.unref()
    this.every.unref()
  }

  public stop(): void {
    clearTimeout(this.first)
    clearInterval(this.every)
    this.first = undefined
    this.every = undefined
  }

  private tick(): void {
    if (this.running) return

    this.running = true
    this.run()
      .catch((error: unknown) => this.options.onError?.(error))
      .finally(() => {
        this.running = false
      })
  }
}
