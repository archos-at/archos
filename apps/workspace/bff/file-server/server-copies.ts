import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileServerKeptFile } from '@/lib/db/schema/file-servers'
import { ask, forgetSent } from './ask'
import { folded, joined, lastNameOf, type MountPlace } from './mount'
import { sheetWordsOf } from './next-index'
import { linkedFolderOf, type Mounted } from './reach'
import { isAsKept, type There } from './standing'
import { FILE_SERVER_LIMITS } from './wire'

const FINDING_MS = 40_000
const FINGERPRINT_MS = 120_000
const PATTERN_CHARACTERS = 1000
const MEANT_AS_PATTERN = /[[\]{}*?,/\\]/g

export interface ServerCopy {
  place: MountPlace<Mounted>
  path: string
  size: number
  modified: Date
}

export const answersNow = (mounted: Mounted): boolean => {
  const { connected, problem } = linkedFolderOf(mounted)
  return connected && problem === null
}

export function patternsFor(names: readonly string[]): string[] {
  const patterns: string[] = []
  let together: string[] = []
  const written = () => (together.length === 1 ? together[0] : `{${together.join(',')}}`)
  for (const name of new Set(names.map((one) => one.replace(MEANT_AS_PATTERN, '?')))) {
    if (name.length + 2 > PATTERN_CHARACTERS) continue
    together.push(name)
    if (written().length <= PATTERN_CHARACTERS) continue
    together.pop()
    patterns.push(written())
    together = [name]
  }
  return together.length > 0 ? [...patterns, written()] : patterns
}

const nearestFirst = (one: ServerCopy, other: ServerCopy): number =>
  other.modified.getTime() - one.modified.getTime() || one.path.split('/').length - other.path.split('/').length || one.path.localeCompare(other.path)

export interface Named {
  files: ServerCopy[]
  /** Every folder said all it holds: only then is it known that no other file has the name. */
  complete: boolean
}

async function filesIn(session: AuthorizedSession, one: Mounted, patterns: readonly string[], signal?: AbortSignal): Promise<Named> {
  const files: ServerCopy[] = []
  let complete = true
  const questionId = randomUUID()
  for (const pattern of patterns) {
    const { result } = await ask(session, one.server, { tool: 'glob', arguments: { folder: one.folder, pattern, limit: FILE_SERVER_LIMITS.rows }, timeoutMs: FINDING_MS, questionId }, signal)
    complete &&= result.complete
    for (const { path: below, size, modified } of result.files) {
      if (size !== undefined && modified !== undefined) files.push({ place: { mounted: one, below }, path: joined(one.folder, below), size, modified: new Date(modified) })
    }
  }
  return { files, complete }
}

export function filesNamed(session: AuthorizedSession, mounted: readonly Mounted[], names: readonly string[], signal?: AbortSignal): Promise<Named> {
  const wanted = new Set(names.map(folded))
  return filesWhere(session, mounted, patternsFor(names), (name) => wanted.has(name), signal)
}

const LETTERS_THAT_TELL_NAMES_APART = 3

export async function filesLike(session: AuthorizedSession, mounted: readonly Mounted[], name: string, signal?: AbortSignal): Promise<ServerCopy[]> {
  const words = sheetWordsOf(name)
  const [longest = ''] = words.toSorted((one, other) => other.length - one.length)
  if (longest.length < LETTERS_THAT_TELL_NAMES_APART) return []
  const extension = folded(name.slice(name.lastIndexOf('.')))
  const { files } = await filesWhere(session, mounted, [`*${longest.replace(MEANT_AS_PATTERN, '?')}*`], (one) => one.endsWith(extension) && words.every((word) => one.includes(word)), signal)
  return files
}

async function filesWhere(session: AuthorizedSession, mounted: readonly Mounted[], patterns: readonly string[], isWanted: (foldedName: string) => boolean, signal?: AbortSignal): Promise<Named> {
  const found = new Map<string, ServerCopy>()
  const answering = mounted.filter(answersNow)
  let complete = answering.length === mounted.length
  for (const one of answering) {
    try {
      const there = await filesIn(session, one, patterns, signal)
      complete &&= there.complete
      for (const file of there.files) if (isWanted(folded(lastNameOf(file.path)))) found.set(`${one.server.id} ${file.path}`, file)
    } catch (error) {
      if (!(error instanceof ApiError) || signal?.aborted) throw error
      complete = false
    }
  }
  return { files: [...found.values()].toSorted(nearestFirst), complete }
}

export async function filesBeside(session: AuthorizedSession, mounted: Mounted, below: string, signal?: AbortSignal): Promise<ServerCopy[]> {
  try {
    const { result } = await ask(session, mounted.server, { tool: 'list', arguments: { folder: mounted.folder, ...(below ? { path: below } : {}), limit: FILE_SERVER_LIMITS.rows }, timeoutMs: FINDING_MS }, signal)
    return result.entries.flatMap(({ kind, path, size, modified }) =>
      kind === 'file' && size !== undefined && modified !== undefined ? [{ place: { mounted, below: path }, path: joined(mounted.folder, path), size, modified: new Date(modified) }] : []
    )
  } catch (error) {
    if (!(error instanceof ApiError) || signal?.aborted) throw error
    return []
  }
}

/** One file as it lies there now, null where it lies no more, undefined where the server cannot say. No byte of it leaves the server, not even from a program that knows no fingerprints. */
export async function lookAt(session: AuthorizedSession, { mounted, below }: MountPlace<Mounted>, { fingerprint, signal }: { fingerprint: boolean; signal?: AbortSignal }): Promise<There | null | undefined> {
  const question = { folder: mounted.folder, path: below, max_bytes: 1, ...(fingerprint ? { fingerprint } : {}) }
  try {
    const { result, sent } = await ask(session, mounted.server, { tool: 'send', arguments: question, timeoutMs: FINGERPRINT_MS }, signal)
    await forgetSent(session, sent.fileId)
    if (result.problem === 'not_found') return null
    if (result.size === undefined || result.modified === undefined) return undefined
    return { size: result.size, modified: new Date(result.modified), sha256: result.sha256 ?? null }
  } catch (error) {
    if (!(error instanceof ApiError) || signal?.aborted) throw error
    return error instanceof NotFoundError ? null : undefined
  }
}

export interface Content {
  size: number
  sha256: string
}

/** The first of the files whose content is exactly one of these. One that still has the size and date it was copied with is taken for that copy, here as at its place. */
export async function identicalAmong(session: AuthorizedSession, files: readonly ServerCopy[], contents: readonly Content[], { kept, atMost, signal }: { kept?: FileServerKeptFile; atMost: number; signal?: AbortSignal }): Promise<(ServerCopy & Content) | null> {
  let compared = 0
  for (const file of files) {
    if (kept && isAsKept(kept, file)) return { ...file, sha256: kept.sha256 }
    if (compared === atMost || !contents.some(({ size }) => size === file.size)) continue
    compared += 1
    const there = await lookAt(session, file.place, { fingerprint: true, signal })
    const same = contents.find(({ sha256 }) => sha256 === there?.sha256)
    if (same) return { ...file, ...same }
  }
  return null
}
