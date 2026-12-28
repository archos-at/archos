import { join } from 'node:path'
import { z } from 'zod'
import { readIfThere, writePrivateFile } from '../config/private-file.ts'
import { readingSchema, syncFolderSchema } from './wire.ts'

const STILL_RUNNING_MS = 90_000

export const statusSchema = z.object({
  state: z.enum(['connecting', 'connected', 'away', 'revoked', 'not_connected', 'config']),
  /** Since when it is in this state. */
  since: z.string(),
  /** Written with every sign of life, so an old moment means the program is not running. */
  at: z.string(),
  pid: z.number(),
  version: z.string(),
  lastContactAt: z.string().nullable(),
  problem: z.object({ kind: z.string(), details: z.record(z.string(), z.string()) }).nullable(),
  folders: z.array(syncFolderSchema),
  reading: readingSchema.nullable(),
})
export type Status = z.infer<typeof statusSchema>

const statusPath = (dataFolder: string): string => join(dataFolder, 'status.json')

export const writeStatus = (dataFolder: string, status: Status): void => writePrivateFile(statusPath(dataFolder), `${JSON.stringify(status, null, 2)}\n`)

export function readStatus(dataFolder: string): Status | null {
  try {
    const read = statusSchema.safeParse(JSON.parse(readIfThere(statusPath(dataFolder)) ?? 'null'))
    return read.success ? read.data : null
  } catch {
    return null
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export const isRunning = (status: Status | null, now = Date.now()): status is Status =>
  status !== null && now - Date.parse(status.at) < STILL_RUNNING_MS && isAlive(status.pid)
