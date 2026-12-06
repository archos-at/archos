import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import type { DbTransaction } from '@/lib/db/executor'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { internalRead } from '@/lib/documents/document-reader'
import { presentGlobalIds, viewGlobalIds } from './viewpoint-carry'
import { insertViewpoint } from './viewpoint-repository'
import { viewpointValues } from './viewpoint-values'
import type { ParsedViewpoint, ViewpointOrigin } from './viewpoint-wire'

const NAMED_UNKNOWN = 5

/** A model takes marks only on a view of it; a view without a camera names elements the ready model has. */
export async function requireMarkPlaces(
  session: AuthorizedSession,
  doc: Document,
  views: readonly (ParsedViewpoint | undefined)[]
): Promise<void> {
  const model = await findBimModelByDocument(doc.id, session.organizationId, internalRead('reloaded'))
  const onView = views.filter((view): view is ParsedViewpoint => view !== undefined)
  if (!model) {
    if (onView.length > 0) {
      throw new UnprocessableError('Only a building model takes an annotation on a view.', { field: 'viewpoint', reason: 'not-a-model' })
    }
    return
  }
  if (onView.length < views.length) {
    throw new UnprocessableError(
      'A mark on a building model is set on a view of it: give `viewpoint` with the GlobalIds of the elements it is about in `components.selection`.',
      { field: 'viewpoint', reason: 'model-needs-view' }
    )
  }
  const framed = onView.filter((view) => !view.camera)
  if (framed.length === 0) return
  if (model.status !== 'ready') {
    throw new UnprocessableError('The model is still being read. Set the mark once it is ready.', { field: 'viewpoint', reason: 'model-not-ready' })
  }
  const ids = [...new Set(framed.flatMap(viewGlobalIds))]
  const present = await presentGlobalIds(model.id, session.organizationId, ids)
  const unknown = ids.filter((id) => !present.has(id))
  if (unknown.length > 0) {
    const more = unknown.length > NAMED_UNKNOWN ? ` and ${unknown.length - NAMED_UNKNOWN} more` : ''
    throw new UnprocessableError(
      `The model has no element ${unknown.slice(0, NAMED_UNKNOWN).join(', ')}${more}. Take the GlobalIds from the model.`,
      { field: 'viewpoint', reason: 'unknown-elements' }
    )
  }
}

export async function insertMarkViews(
  tx: DbTransaction,
  rows: readonly DocumentAnnotationRow[],
  views: readonly (ParsedViewpoint | undefined)[],
  owner: { organizationId: string; documentId: string; versionId: string | null; createdBy: string; origin: ViewpointOrigin }
): Promise<void> {
  const inOrder = [...rows].sort((a, b) => a.number - b.number)
  for (const [index, view] of views.entries()) {
    const row = inOrder[index]
    if (!view || !row) continue
    await insertViewpoint(tx, viewpointValues(view, { ...owner, annotationId: row.id }))
  }
}
