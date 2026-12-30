import { join } from 'node:path'
import { z } from 'zod'
import { readIfThere, writePrivateFile } from '../config/private-file.ts'
import { readingSchema, type ReportedUpdate, syncFolderSchema, UPDATE_STATES } from './wire.ts'

const STILL_RUNNING_MS = 90_000

const problemSchema = z.object({ kind: z.string(), details: z.record(z.string(), z.string()) })

/** A later version the workspace offers: on its way, not to be had, given up on after it failed here, or for somebody to put in by hand. */
const updateNewsSchema = z.object({ version: z.string(), state: z.enum(UPDATE_STATES), problem: problemSchema.nullable() })
export type UpdateNews = z.infer<typeof updateNewsSchema>

export const updateWithoutPaths = (news: UpdateNews | null | undefined): ReportedUpdate | null =>
  news ? { version: news.version, state: news.state, problem: news.problem?.kind ?? null, host: news.problem?.details.host?.slice(0, 255) ?? null } : null

export const statusSchema = z.object({
  state: z.enum(['connecting', 'connected', 'away', 'revoked', 'not_connected', 'config']),
  since: z.string(),
  /** Written with every sign of life, so an old moment means the program is not running. */
  at: z.string(),
  pid: z.number(),
  version: z.string(),
  lastContactAt: z.string().nullable(),
  problem: problemSchema.nullable(),
  folders: z.array(syncFolderSchema),
  reading: readingSchema.nullable(),
  /** Null: it is up to date. Absent: nobody has said. */
  update: updateNewsSchema.nullable().optional(),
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
