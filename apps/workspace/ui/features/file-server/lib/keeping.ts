import type { ServerEntry } from '@/adapters/api/file-server-client'
import type { InProject, KeptFile, KeptStatus } from '@/lib/file-server/wire'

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

export interface Keeping {
  running: ReadonlySet<string>
  results: ReadonlyMap<string, Filed>
  keep: (entries: readonly ServerEntry[]) => Promise<void>
}

/** What this page filed, with the state of the file it was then. */
export interface Filed {
  file: KeptFile
  size?: number
  modified?: string
}

const sameState = (entry: ServerEntry, filed: Filed): boolean => entry.size === filed.size && entry.modified === filed.modified

/** Where a file stands in the project: as this page filed it, until the server has another state of it. */
export const inProjectNow = (entry: ServerEntry, filed: Filed | undefined): InProject | null =>
  filed?.file.documentId && sameState(entry, filed) ? { document_id: filed.file.documentId, newer: false } : (entry.in_project ?? null)

export interface Standing {
  inProject: InProject | null
  running: boolean
  failed: boolean
  /** Files it, or its newer state. Null where there is nothing to file, or for who may not. */
  keep: (() => void) | null
}

export function standingOf(entry: ServerEntry, keeping: Keeping | null): Standing {
  const filed = keeping?.results.get(entry.path)
  const running = keeping?.running.has(entry.path) ?? false
  const inProject = inProjectNow(entry, filed)
  return {
    inProject,
    running,
    failed: !running && filed?.file.status === 'failed' && sameState(entry, filed),
    keep: keeping && (inProject === null || inProject.newer) ? () => void keeping.keep([entry]) : null,
  }
}
