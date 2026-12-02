import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getBackendUrl } from '@/lib/backend-proxy'
import { UpstreamError } from '@/lib/api/errors'
import { loadRevisionPair, postToBackend, refusalFor } from '@/lib/documents/revision-compare-service'
import { isMeasureShape } from './measure-shapes'
import { listAnnotations } from './service'
import type { AnnotationView } from './types'
import { backendRecheckSchema, type AnnotationRecheckResponse, type RecheckedMark } from './recheck-wire'

const recheckUrl = (backendUrl: string, collectionName: string): string =>
  `${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/revision-recheck`

const share = (value: number | null): number => Math.min(Math.max(Number.isFinite(value) ? (value ?? 0) : 0, 0), 1)

const rechecked = (annotation: AnnotationView): boolean => annotation.status === 'open' && !isMeasureShape(annotation.shape)

function markOut(annotation: AnnotationView) {
  return {
    id: annotation.id,
    page: annotation.page,
    x: share(annotation.x),
    y: share(annotation.y),
    w: share(annotation.w),
    h: share(annotation.h),
    text: annotation.body,
  }
}

export async function recheckAnnotations(
  session: AuthorizedSession,
  newerId: string,
  olderId: string,
): Promise<AnnotationRecheckResponse> {
  const [newer, older] = await loadRevisionPair(session, newerId, olderId)
  const open = (await listAnnotations(session, older.id)).annotations.filter(rechecked)
  const base = { olderId: older.id, olderName: older.filename, newerId: newer.id }
  if (open.length === 0) return { ...base, marks: [], withheld: false }

  const response = await postToBackend(session, recheckUrl(getBackendUrl(), newer.collectionName), {
    older: older.filename,
    newer: newer.filename,
    older_id: older.id,
    newer_id: newer.id,
    marks: open.map(markOut),
  })
  if (!response.ok) {
    console.warn('[mark recheck] backend refused:', response.status)
    throw refusalFor(response.status)
  }
  const parsed = backendRecheckSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new UpstreamError('The recheck came back in a form that could not be read')

  const answers = new Map(parsed.data.marks.map((answer) => [answer.id, answer]))
  const marks = open.flatMap((annotation): RecheckedMark[] => {
    const answer = answers.get(annotation.id)
    if (!answer) return []
    const { id: _, ...said } = answer
    return [
      {
        annotationId: annotation.id,
        number: annotation.number,
        kind: annotation.kind,
        body: annotation.body,
        page: annotation.page,
        place: { x: annotation.x, y: annotation.y, w: annotation.w ?? 0, h: annotation.h ?? 0 },
        ...said,
        canCarry: annotation.carryTarget?.documentId === newer.id,
        canEdit: annotation.canEdit,
      },
    ]
  })
  return { ...base, marks, withheld: parsed.data.withheld }
}
