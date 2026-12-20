import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { BIM_ELEMENT_PAGE_LIMIT, findBimElementsByGlobalIds } from '@/lib/bim/element-queries'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import type { DbTransaction } from '@/lib/db/executor'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { Document } from '@/lib/db/schema/documents'
import { internalRead } from '@/lib/documents/document-reader'
import { findViewpoint, insertViewpoint } from './viewpoint-repository'
import { snapshotBytes, storeSnapshot } from './viewpoint-service'
import { viewpointValues } from './viewpoint-values'
import { viewpointViewOf } from './viewpoint-view'
import type { ParsedViewpoint } from './viewpoint-wire'

export const viewGlobalIds = (view: ParsedViewpoint): string[] => [
  ...new Set([
    ...view.components.selection,
    ...view.components.coloring.flatMap((entry) => entry.globalIds),
    ...(view.pin?.globalId ? [view.pin.globalId] : []),
  ]),
]

export async function presentGlobalIds(modelId: string, organizationId: string, globalIds: readonly string[]): Promise<Set<string>> {
  const present = new Set<string>()
  for (let at = 0; at < globalIds.length; at += BIM_ELEMENT_PAGE_LIMIT) {
    const rows = await findBimElementsByGlobalIds(modelId, organizationId, globalIds.slice(at, at + BIM_ELEMENT_PAGE_LIMIT))
    for (const row of rows) present.add(row.globalId)
  }
  return present
}

export function onlyPresent(view: ParsedViewpoint, present: ReadonlySet<string>): ParsedViewpoint {
  const keep = (ids: readonly string[]) => ids.filter((id) => present.has(id))
  const pin = view.pin ? { point: view.pin.point, ...(view.pin.globalId && present.has(view.pin.globalId) ? { globalId: view.pin.globalId } : {}) } : view.pin
  return {
    ...view,
    components: {
      ...view.components,
      selection: keep(view.components.selection),
      coloring: view.components.coloring
        .map((entry) => ({ ...entry, globalIds: keep(entry.globalIds) }))
        .filter((entry) => entry.globalIds.length > 0),
    },
    pin,
  }
}

/** The model a mark's view is carried onto, ready to say which elements it has; a model still being read refuses the carry. */
export async function readyModelOf(session: AuthorizedSession, doc: Document): Promise<{ id: string }> {
  const model = await findBimModelByDocument(doc.id, session.organizationId, internalRead('reloaded'))
  if (!model) throw new UnprocessableError('A mark on a model goes on only to a model.', { field: 'carryToCurrent', reason: 'not-a-model' })
  if (model.status !== 'ready') {
    throw new UnprocessableError('The new Fassung of the model is still being read. Carry the mark once it is ready.', {
      field: 'carryToCurrent',
      reason: 'model-not-ready',
    })
  }
  return model
}

export interface PreparedCarry {
  source: AnnotationViewpointRow
  view: ParsedViewpoint
  kept: number
  of: number
}

export async function prepareViewCarry(
  session: AuthorizedSession,
  fromAnnotationId: string,
  modelId: string
): Promise<PreparedCarry | null> {
  const source = await findViewpoint(session.organizationId, fromAnnotationId)
  if (!source) return null
  const view = viewpointViewOf(source)
  const parsed: ParsedViewpoint = { camera: view.camera, clippingPlanes: view.clippingPlanes, components: view.components, pin: view.pin }
  const ids = viewGlobalIds(parsed)
  const present = await presentGlobalIds(modelId, session.organizationId, ids)
  return { source, view: onlyPresent(parsed, present), kept: ids.filter((id) => present.has(id)).length, of: ids.length }
}

/** The carried view, written in the transaction that carries the mark, so a mark is never carried without it. */
export function insertCarriedView(
  tx: DbTransaction,
  session: AuthorizedSession,
  prepared: PreparedCarry,
  target: { doc: Document; annotationId: string }
): Promise<AnnotationViewpointRow> {
  return insertViewpoint(
    tx,
    viewpointValues(prepared.view, {
      organizationId: session.organizationId,
      documentId: target.doc.id,
      annotationId: target.annotationId,
      versionId: target.doc.publishedVersionId ?? null,
      createdBy: session.userId,
      origin: 'carried',
      carriedFromId: prepared.source.id,
    })
  )
}

/** The earlier view's picture on the carried one, until someone sets a new one; a picture that cannot be copied is left out. */
export async function carryPicture(prepared: PreparedCarry, doc: Document, carried: AnnotationViewpointRow): Promise<void> {
  if (!prepared.source.snapshotType) return
  const bytes = await snapshotBytes(prepared.source).catch(() => null)
  if (!bytes) return
  await storeSnapshot(doc, carried, { contentType: prepared.source.snapshotType, bytes }).catch((error: unknown) =>
    console.warn('[viewpoint carry] the picture was not carried:', error)
  )
}
