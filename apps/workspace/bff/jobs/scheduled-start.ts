export interface ScheduledStart {
  dueAt?: Date
  waitUntil?: WaitUntil
  startingRunId?: string
  /** Lets a broken connection through as it is: the caller asks the agent host later whether it took the run. */
  mayAskAgain?: boolean
}

/** Null once waiting longer would run into the next turn, or was tried often enough. */
export type WaitUntil = (retryAfterSeconds: number | null) => Date | null

/** Nothing of the run exists yet, so the whole start can be tried again at `until`. */
export class RunPostponedError extends Error {
  constructor(
    readonly until: Date,
    options: ErrorOptions,
  ) {
    super('The run could not start yet and waits', options)
    this.name = 'RunPostponedError'
  }
}
