import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { postToBackend } from '@/lib/documents/revision-compare-service'
import type { AnnotationRecord } from './repository'
import { backendRecheckSchema } from './recheck-wire'

export interface CarriedPlace {
  page: number
  x: number
  y: number
  w: number | null
  h: number | null
}

export const share = (value: number | null): number => Math.min(Math.max(Number.isFinite(value) ? (value ?? 0) : 0, 0), 1)

export function landingOf(mark: Pick<AnnotationRecord, 'w' | 'h'>, placed: { page: number; x: number; y: number; w: number; h: number }): CarriedPlace {
  if (mark.w === null || mark.h === null) {
    return { page: placed.page, x: share(placed.x + placed.w / 2), y: share(placed.y + placed.h / 2), w: null, h: null }
  }
  return { page: placed.page, x: share(placed.x), y: share(placed.y), w: share(placed.w), h: share(placed.h) }
}

export async function placeOnReplacement(
  session: AuthorizedSession,
  older: Document,
  newer: Document,
  mark: AnnotationRecord,
): Promise<CarriedPlace | null> {
  return (await placeOnNewer(session, older, newer, [mark])).get(mark.id) ?? null
}

type PlacedMark = Pick<AnnotationRecord, 'id' | 'page' | 'x' | 'y' | 'w' | 'h' | 'body'>

type ComparedDocument = Pick<Document, 'id' | 'filename' | 'collectionName'>

export function askWhereMarksLie(session: AuthorizedSession, older: ComparedDocument, newer: ComparedDocument, marks: readonly PlacedMark[]): Promise<Response> {
  return postToBackend(session, `${getBackendUrl()}/v1/collections/${encodeURIComponent(newer.collectionName)}/revision-recheck`, {
    older: older.filename,
    newer: newer.filename,
    older_id: older.id,
    newer_id: newer.id,
    marks: marks.map((mark) => ({ id: mark.id, page: mark.page, x: share(mark.x), y: share(mark.y), w: share(mark.w), h: share(mark.h), text: mark.body })),
  })
}

/** Where marks of an older revision lie on a newer one, by the alignment the recheck uses; a mark it cannot place is left out. */
export async function placeOnNewer(
  session: AuthorizedSession,
  older: Document,
  newer: Document,
  marks: readonly PlacedMark[],
): Promise<Map<string, CarriedPlace>> {
  const places = new Map<string, CarriedPlace>()
  if (marks.length === 0) return places
  try {
    const response = await askWhereMarksLie(session, older, newer, marks)
    if (!response.ok) return places
    const parsed = backendRecheckSchema.safeParse(await response.json().catch(() => null))
    if (!parsed.success) return places
    const byId = new Map(marks.map((mark) => [mark.id, mark]))
    for (const answer of parsed.data.marks) {
      const mark = byId.get(answer.id)
      if (mark && answer.placed) places.set(mark.id, landingOf(mark, answer.placed))
    }
    return places
  } catch {
    return places
  }
}
