import type { ServerEntry } from '@/adapters/api/file-server-client'
import type { InProject, KeptFile, KeptStatus } from '@/lib/file-server/wire'
import { lastStep } from './address'

export type KeptByStatus = Record<Exclude<KeptStatus, 'name_taken'>, readonly KeptFile[]>

export const byStatus = (files: readonly KeptFile[]): KeptByStatus => {
  const of = (status: KeptStatus): KeptFile[] => files.filter((file) => file.status === status)
  return { kept: of('kept'), new_version: of('new_version'), already_there: of('already_there'), failed: of('failed') }
}

const SENTENCES = [
  ['kept', 'place.kept'],
  ['new_version', 'place.keptNewer'],
  ['already_there', 'place.keptAlready'],
  ['failed', 'place.keptFailed'],
] as const satisfies readonly (readonly [keyof KeptByStatus, string])[]

export type KeptSentence = (typeof SENTENCES)[number][1]

export function toldOf(files: readonly KeptFile[], say: (sentence: KeptSentence, about: { count: number; name: string }) => string): string {
  const parted = byStatus(files)
  return SENTENCES.flatMap(([status, sentence]) => {
    const some = parted[status]
    return some.length > 0 ? [say(sentence, { count: some.length, name: some[0].name })] : []
  }).join(' ')
}

/** So few are copied while the page waits for them; more are a run on the office's side. */
export const COPIED_AT_ONCE = 10

export const notCopied = (path: string): KeptFile => ({ path, status: 'failed', documentId: null, name: lastStep(path) })

export async function keptInTurn(paths: readonly string[], copy: (paths: string[]) => Promise<readonly KeptFile[]>): Promise<KeptFile[]> {
  const files: KeptFile[] = []
  for (let from = 0; from < paths.length; from += COPIED_AT_ONCE) {
    try {
      files.push(...(await copy(paths.slice(from, from + COPIED_AT_ONCE))))
    } catch (error) {
      if (from === 0) throw error
      return [...files, ...paths.slice(from).map(notCopied)]
    }
  }
  return files
}

const HEAVY = { files: 200, bytes: 1_000_000_000 }

/** Big enough to say how big before it starts. */
export const isHeavy = ({ files, bytes }: { files: number; bytes: number }): boolean => files > HEAVY.files || bytes > HEAVY.bytes

export type Whereabouts = { at: 'top' } | { at: 'folder' | 'newFolder'; folder: string } | { at: 'several'; count: number }

export function whereaboutsOf(files: readonly KeptFile[], chosen?: string): Whereabouts | null {
  const kept = byStatus(files).kept
  if (kept.length === 0) return null
  if (chosen !== undefined) return { at: 'folder', folder: chosen }
  const places = new Map(kept.flatMap(({ filedIn }) => (filedIn ? [[filedIn.path, filedIn] as const] : [])))
  if (places.size > 1) return { at: 'several', count: places.size }
  const [only] = places.values()
  if (!only) return null
  return only.folderId === null ? { at: 'top' } : { at: only.isNew ? 'newFolder' : 'folder', folder: only.path }
}

const PROBLEMS = {
  too_large: 'tooLarge',
  FILE_TOO_LARGE: 'tooLarge',
  empty: 'empty',
  unreadable: 'unreadable',
  changed: 'changed',
  not_found: 'notFound',
  server_away: 'away',
  folder_unreachable: 'away',
  unreachable: 'away',
  timeout: 'away',
  STORAGE_QUOTA_EXCEEDED: 'full',
  disconnected: 'away',
  damaged: 'away',
  file_type: 'type',
} as const

export type ProblemWord = (typeof PROBLEMS)[keyof typeof PROBLEMS] | 'other'

export const problemWord = (problem: string | undefined): ProblemWord => (problem !== undefined && Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem as keyof typeof PROBLEMS] : 'other')

export interface ChosenFolder {
  folderId: string | null
  label: string
}

export interface Keeping {
  running: ReadonlySet<string>
  results: ReadonlyMap<string, Filed>
  /** Answers false when the person thought better of it. */
  keep: (entries: readonly ServerEntry[], into?: ChosenFolder) => Promise<boolean>
  keepFolder: (path: string) => Promise<void>
  chooseFor: (entries: readonly ServerEntry[]) => void
}

/** What this page filed, with the state of the file it was then. */
export interface Filed {
  file: KeptFile
  size?: number
  modified?: string
  undone?: boolean
}

const sameState = (entry: ServerEntry, filed: Filed): boolean => entry.size === filed.size && entry.modified === filed.modified

/** Where a file stands in the project: as this page filed it, until the server has another state of it. */
export const inProjectNow = (entry: ServerEntry, filed: Filed | undefined): InProject | null => {
  if (filed?.undone) return entry.in_project?.document_id === filed.file.documentId ? null : (entry.in_project ?? null)
  return filed?.file.documentId && sameState(entry, filed) ? { document_id: filed.file.documentId, newer: false } : (entry.in_project ?? null)
}

export interface Standing {
  inProject: InProject | null
  running: boolean
  problem: ProblemWord | null
  /** Files it, or its newer state. Null where there is nothing to file, or for who may not. */
  keep: (() => void) | null
  keepElsewhere: (() => void) | null
}

export function standingOf(entry: ServerEntry, keeping: Keeping | null): Standing {
  const filed = keeping?.results.get(entry.path)
  const running = keeping?.running.has(entry.path) ?? false
  const inProject = inProjectNow(entry, filed)
  return {
    inProject,
    running,
    problem: !running && filed?.file.status === 'failed' && sameState(entry, filed) ? problemWord(filed.file.problem) : null,
    keep: keeping && (inProject === null || inProject.newer) ? () => void keeping.keep([entry]) : null,
    keepElsewhere: keeping && inProject === null ? () => keeping.chooseFor([entry]) : null,
  }
}
