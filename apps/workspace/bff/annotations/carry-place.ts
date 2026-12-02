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

const share = (value: number | null): number => Math.min(Math.max(Number.isFinite(value) ? (value ?? 0) : 0, 0), 1)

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
  try {
    const url = `${getBackendUrl()}/v1/collections/${encodeURIComponent(newer.collectionName)}/revision-recheck`
    const response = await postToBackend(session, url, {
      older: older.filename,
      newer: newer.filename,
      older_id: older.id,
      newer_id: newer.id,
      marks: [{ id: mark.id, page: mark.page, x: share(mark.x), y: share(mark.y), w: share(mark.w), h: share(mark.h), text: mark.body }],
    })
    if (!response.ok) return null
    const parsed = backendRecheckSchema.safeParse(await response.json().catch(() => null))
    const placed = parsed.success ? parsed.data.marks.find((answer) => answer.id === mark.id)?.placed : null
    return placed ? landingOf(mark, placed) : null
  } catch {
    return null
  }
}
