import { join } from 'node:path'
import { z } from 'zod'
import { readIfThere } from '../config/private-file.ts'
import { Problem } from '../config/problem.ts'
import { filesOf } from './log.ts'
import type { Call, Outcome } from './wire.ts'

/** Where the office reads on its own disk what was looked at and what left. Nothing of it is ever sent. */
export const recordPath = (dataFolder: string): string => join(dataFolder, 'log', 'looked-at.log')

export const DID = ['listed', 'searched', 'read', 'sent', 'saved'] as const

export const lookedSchema = z.object({
  at: z.string(),
  did: z.enum(DID),
  place: z.string(),
  /** Where below it was searched; the files are named from `place` on. */
  below: z.string().optional(),
  wording: z.string().optional(),
  found: z.number().optional(),
  files: z.array(z.string()).optional(),
  bytes: z.number().optional(),
})
export type Looked = z.infer<typeof lookedSchema>

interface Told {
  path?: string
  size?: number
  total?: number
  sha256?: string
  files?: { path: string; text?: unknown[]; lines?: unknown[] }[]
}

const LONGEST_WORDING = 300
const inside = (folder: unknown, ...below: unknown[]): string => [folder, ...below].filter((part) => typeof part === 'string' && part !== '').join('/')
const names = (files: Told['files']): string[] => (files ?? []).map(({ path }) => path)

/** Null when nothing was shown and nothing left: the call failed or no file had a text. */
export function lookedAt({ name, arguments: asked }: Pick<Call, 'name' | 'arguments'>, outcome: Outcome, now = new Date()): Looked | null {
  if (outcome.outcome !== 'completed') return null
  const told = outcome.result as Told
  const at = now.toISOString()
  const place = inside(asked.folder, asked.path)
  const wording = asked.pattern ?? asked.name_contains
  const searched = typeof wording === 'string' ? { wording: wording.slice(0, LONGEST_WORDING), found: told.total } : {}
  if (name === 'grep') {
    const quoted = (told.files ?? []).filter(({ lines }) => lines && lines.length > 0)
    return { at, did: 'searched', place: inside(asked.folder), ...(asked.path ? { below: inside(asked.path) } : {}), ...searched, ...(quoted.length > 0 ? { files: names(quoted) } : {}) }
  }
  if (name === 'glob' || name === 'list') return { at, did: typeof wording === 'string' ? 'searched' : 'listed', place, ...searched }
  if (name === 'read') {
    const read = (told.files ?? []).filter(({ text }) => text && text.length > 0)
    return read.length > 0 ? { at, did: 'read', place: inside(asked.folder), files: names(read) } : null
  }
  if (name === 'send' && asked.fingerprint) return told.sha256 ? { at, did: 'listed', place } : null
  if (name === 'send') return told.sha256 ? { at, did: 'sent', place: inside(asked.folder, told.path), bytes: told.size } : null
  return name === 'save' ? { at, did: 'saved', place: inside(asked.folder, told.path), bytes: told.size } : null
}

export const onOneVisibleLine = (written: string): string => written.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, (sign) => `<U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>`)

export const looksIn = (written: string): Looked[] =>
  written.split('\n').flatMap((line) => {
    try {
      return [lookedSchema.parse(JSON.parse(line))]
    } catch {
      return []
    }
  })

function readable(path: string): string {
  try {
    return readIfThere(path) ?? ''
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EACCES') throw new Problem('closed', { path })
    throw error
  }
}

export function* newestFilesFirst(path: string): Generator<Looked[]> {
  for (const file of filesOf(path).reverse()) yield looksIn(readable(file))
}

export function latestLooks(path: string, most: number): Looked[] {
  const latest: Looked[] = []
  for (const looks of newestFilesFirst(path)) {
    latest.push(...looks.reverse())
    if (latest.length >= most) break
  }
  return latest.slice(0, most)
}
