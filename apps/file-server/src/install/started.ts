import { setTimeout as pause } from 'node:timers/promises'
import { Problem } from '../config/problem.ts'
import { isRunning, readStatus } from '../link/status.ts'
import { serviceLogPath } from './supervise.ts'

/** The system starts a service in its own time, and a virus scanner may look at a new program first. */
export async function untilStarted(dataFolder: string, { patienceMs = 60_000, lookMs = 250 } = {}): Promise<void> {
  const ends = Date.now() + patienceMs
  while (!isRunning(readStatus(dataFolder))) {
    if (Date.now() >= ends) throw new Problem('not_started', { log: serviceLogPath(dataFolder) })
    await pause(lookMs)
  }
}
