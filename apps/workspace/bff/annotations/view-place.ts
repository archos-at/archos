import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import type { DbTransaction } from '@/lib/db/executor'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { internalRead } from '@/lib/documents/document-reader'
import { selectionBox, type ModelSourceRef } from '@/lib/bim/model-bounds'
import { frameBox } from './view-frame'
import { presentGlobalIds, viewGlobalIds } from './viewpoint-carry'
import { insertViewpoint } from './viewpoint-repository'
import { viewpointValues } from './viewpoint-values'
import type { ParsedViewpoint, ViewpointCamera, ViewpointOrigin } from './viewpoint-wire'

export type PlacedViewpoint = ParsedViewpoint & { camera: ViewpointCamera }

const NAMED_UNKNOWN = 5

const hasCamera = (view: ParsedViewpoint): view is PlacedViewpoint => Boolean(view.camera)

/** A model takes marks only on a view of it; a view without a camera names elements the ready model has and gets the camera that frames them. */
export async function placeMarkViews(
  session: AuthorizedSession,
  doc: Document,
  views: readonly (ParsedViewpoint | undefined)[]
): Promise<(PlacedViewpoint | undefined)[]> {
  const model = await findBimModelByDocument(doc.id, session.organizationId, internalRead('reloaded'))
  const onView = views.filter((view): view is ParsedViewpoint => view !== undefined)
  if (!model) {
    if (onView.length > 0) {
      throw new UnprocessableError('Only a building model takes an annotation on a view.', { field: 'viewpoint', reason: 'not-a-model' })
    }
    return views.map(() => undefined)
  }
  if (onView.length < views.length) {
    throw new UnprocessableError(
      'A mark on a building model is set on a view of it: give `viewpoint` with the GlobalIds of the elements it is about in `components.selection`.',
      { field: 'viewpoint', reason: 'model-needs-view' }
    )
  }
  const framed = onView.filter((view) => !view.camera)
  if (framed.length === 0) return views.map((view) => (view && hasCamera(view) ? view : undefined))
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
  const source = modelSourceOf(session, doc, model.id)
  return Promise.all(
    views.map(async (view) => {
      if (!view) return view
      const placed = await framedView(source, view)
      if (!placed) {
        throw new UnprocessableError('The model has no shape to frame these elements on. Give the view a `camera`.', {
          field: 'viewpoint',
          reason: 'nothing-to-frame',
        })
      }
      return placed
    })
  )
}

export const modelSourceOf = (session: AuthorizedSession, doc: Document, modelId: string): ModelSourceRef => ({
  modelId,
  organizationId: session.organizationId,
  storageKey: doc.storageKey,
  storageBucket: doc.storageBucket,
})

/** Null when the model has no shape to frame the view on. */
export async function framedView(source: ModelSourceRef, view: ParsedViewpoint): Promise<PlacedViewpoint | null> {
  if (hasCamera(view)) return view
  const box = await selectionBox(source, view.components.selection)
  return box ? { ...view, camera: frameBox(box) } : null
}

export async function insertMarkViews(
  tx: DbTransaction,
  rows: readonly DocumentAnnotationRow[],
  views: readonly (PlacedViewpoint | undefined)[],
  owner: { organizationId: string; documentId: string; versionId: string | null; createdBy: string; origin: ViewpointOrigin }
): Promise<void> {
  const inOrder = [...rows].sort((a, b) => a.number - b.number)
  for (const [index, view] of views.entries()) {
    const row = inOrder[index]
    if (!view || !row) continue
    await insertViewpoint(tx, viewpointValues(view, { ...owner, annotationId: row.id }))
  }
}
