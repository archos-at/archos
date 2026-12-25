export const RUN_READ_INTERVAL_MS = 1500
export const RUN_READ_FAILURES_TOLERATED = 5

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function followRun<Run extends { id: string }>(
  run: Run,
  { isWorking, read }: { isWorking: (run: Run) => boolean; read: (runId: string) => Promise<Run> },
  wait: (ms: number) => Promise<void> = pause
): Promise<Run> {
  let current = run
  let failures = 0
  while (isWorking(current)) {
    await wait(RUN_READ_INTERVAL_MS)
    try {
      current = await read(current.id)
      failures = 0
    } catch (error) {
      failures += 1
      if (failures > RUN_READ_FAILURES_TOLERATED) throw error
    }
  }
  return current
}
