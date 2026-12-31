import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const FILE_BYTES = 5_000_000
const FILES_KEPT = 5
const LONGEST_VALUE = 300
const SECRET = /[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}|[A-Za-z0-9_-]{40,}/gi

export type LogValue = string | number | boolean | null | undefined
export interface Log {
  (event: string, details?: Record<string, LogValue>): void
}

export const logPath = (dataFolder: string): string => join(dataFolder, 'log', 'file-server.log')

const safe = (value: LogValue): LogValue => (typeof value === 'string' ? value.replace(SECRET, '[hidden]').slice(0, LONGEST_VALUE) : value)

export function withoutNames(line: string): string {
  const [what = ''] = line.replace(/[“"'‘].*[”"'’]/gs, '…').split(':')
  const why = /\b(?:E[A-Z]{3,}|ERR_[A-Z_]+)\b/.exec(line.slice(line.indexOf(':') + 1))?.[0]
  return why ? `${what} (${why})` : what
}

export const logLine = (event: string, details: Record<string, LogValue> = {}, now = new Date()): string =>
  `${JSON.stringify({ at: now.toISOString(), event, ...Object.fromEntries(Object.entries(details).map(([key, value]) => [key, safe(value)])) })}\n`

/** Appends line by line, and never takes more room than `kept` files of `fileBytes`. */
export function openLines(path: string, { fileBytes = FILE_BYTES, kept = FILES_KEPT }: { fileBytes?: number; kept?: number } = {}): (line: string) => void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  let size = sizeOf(path)
  return (line) => {
    try {
      if (size > 0 && size + Buffer.byteLength(line) > fileBytes) {
        turn(path, kept)
        size = 0
      }
      appendFileSync(path, line, { mode: 0o600 })
      size += Buffer.byteLength(line)
    } catch {
      // A full disk must not stop the answers.
    }
  }
}

/** One line of JSON per event. What a file is called, what is in it and what opens the connection never gets here. */
export function openLog(path: string, room?: { fileBytes?: number; kept?: number }): Log {
  const write = openLines(path, room)
  return (event, details) => write(logLine(event, details))
}

export const filesOf = (path: string): string[] => [...Array.from({ length: FILES_KEPT - 1 }, (_, index) => `${path}.${FILES_KEPT - 1 - index}`), path]

function turn(path: string, kept: number): void {
  rmSync(`${path}.${kept - 1}`, { force: true })
  for (let number = kept - 2; number >= 1; number -= 1) moveIfThere(`${path}.${number}`, `${path}.${number + 1}`)
  moveIfThere(path, kept > 1 ? `${path}.1` : `${path}.0`)
}

function moveIfThere(from: string, to: string): void {
  try {
    renameSync(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

export const noLog: Log = () => {}
