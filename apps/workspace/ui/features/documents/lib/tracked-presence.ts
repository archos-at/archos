import type { TrackedFile, TrackedFileStatus } from '../types'

const GONE: ReadonlySet<TrackedFileStatus> = new Set(['failed', 'canceled', 'deleting'])

export function isPresentInSession(file: Pick<TrackedFile, 'status'>): boolean {
  return !GONE.has(file.status)
}

export function staleEntriesFor(files: readonly File[], tracked: readonly TrackedFile[]): string[] {
  const names = new Set(files.map((file) => file.name))
  return tracked.filter((entry) => !isPresentInSession(entry) && names.has(entry.fileName)).map((entry) => entry.id)
}
