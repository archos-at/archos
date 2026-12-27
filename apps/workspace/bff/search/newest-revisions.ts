import type { NewestRevision } from '@/lib/documents/revision-links'

/** Keeps the ranking of the sheets, and puts the states of one sheet together where its best one stands, the newest first. */
export function newestStateFirst<T extends { id: string; newest?: NewestRevision | null }>(hits: readonly T[]): T[] {
  const sheetOf = (hit: T): string => (hit.newest && hit.newest.standing !== 'unclear' ? hit.newest.id : hit.id)
  const stepsOf = (hit: T): number => (sheetOf(hit) === hit.id ? 0 : (hit.newest?.steps ?? 0))
  return [...Map.groupBy(hits, sheetOf).values()].flatMap((states) => states.toSorted((a, b) => stepsOf(a) - stepsOf(b)))
}
