import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { NewestRevision } from '@/lib/documents/revision-links'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import type { DocumentSearchRow } from './document-repository'
import { reachReader, type SearchReach } from './reach'

export async function newestRevisions(
  session: AuthorizedSession,
  reach: SearchReach,
  rows: readonly DocumentSearchRow[]
): Promise<Map<string, NewestRevision>> {
  const sheets = rows
    .filter((row) => row.authoredBy === 'user')
    .map(({ id, filename, collectionName }) => ({ id, filename, collectionName, authoredBy: 'user' as const, authoredByProducer: null, publishedVersionId: null }))
  if (sheets.length === 0) return new Map()
  const links = await loadRevisionLinks(session, sheets, reachReader(reach))
  return new Map([...links].flatMap(([id, { newest }]) => (newest ? [[id, newest] as const] : [])))
}

/** Keeps the ranking of the sheets, and puts the states of one sheet together where its best one stands, the newest first. */
export function newestStateFirst<T extends { id: string; newest?: NewestRevision | null }>(hits: readonly T[]): T[] {
  const sheetOf = (hit: T): string => (hit.newest && hit.newest.standing !== 'unclear' ? hit.newest.id : hit.id)
  const stepsOf = (hit: T): number => (sheetOf(hit) === hit.id ? 0 : (hit.newest?.steps ?? 0))
  return [...Map.groupBy(hits, sheetOf).values()].flatMap((states) => states.toSorted((a, b) => stepsOf(a) - stepsOf(b)))
}
