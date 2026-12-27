import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { UpstreamError } from '@/lib/api/errors'
import { loadRevisionPair, refusalFor } from '@/lib/documents/revision-compare-service'
import { askWhereMarksLie } from './carry-place'
import { listAnnotations } from './service'
import { isOpenItem } from './types'
import { backendRecheckSchema, type AnnotationRecheckResponse, type RecheckedMark } from './recheck-wire'

export async function recheckAnnotations(
  session: AuthorizedSession,
  newerId: string,
  olderId: string,
): Promise<AnnotationRecheckResponse> {
  const [newer, older] = await loadRevisionPair(session, newerId, olderId)
  const open = (await listAnnotations(session, older.id)).annotations.filter(isOpenItem)
  const base = { olderId: older.id, olderName: older.filename, newerId: newer.id }
  if (open.length === 0) return { ...base, marks: [], withheld: false }

  const response = await askWhereMarksLie(session, older, newer, open)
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
