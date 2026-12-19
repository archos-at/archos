import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { replacingDocumentOf } from './carry'
import { placeOnReplacement } from './carry-place'
import { isMeasureShape } from './measure-shapes'
import {
  AlreadyCarriedError,
  carryAnnotationToDocument,
  findDocumentAnnotation,
  updateDocumentAnnotation,
  type AnnotationRecord,
} from './repository'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import { keepMentions } from './mentions'
import { isChangeItem, isOpenItem, type AnnotationView } from './types'
import { PRODUCT_NAME } from '@/lib/brand'
import { surfaceOf } from '@/lib/documents/file-surface'
import { type AnnotationActor, isAssignable, requireWritableDocument } from './annotation-access'
import { announce, markEvent } from './annotation-events'
import { viewOf } from './annotation-views'
import { limitReached, conflict } from './annotation-errors'
import { traceSettled, traceAssigned } from './annotation-notifications'
import { carryPicture, insertCarriedView, prepareViewCarry, readyModelOf } from './viewpoint-carry'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'

export async function versionNamed(session: AuthorizedSession, doc: Document, versionId: string | undefined): Promise<string | null> {
  if (!versionId) return doc.publishedVersionId ?? null
  const version = await findDocumentVersion(versionId, doc.id, session.organizationId)
  if (!version) throw new UnprocessableError('That Fassung is not one of this document.', { field: 'versionId', reason: 'not-this-document' })
  return version.id
}

export async function carryWhenSuperseded(
  session: AuthorizedSession,
  doc: Document,
  created: DocumentAnnotationRow,
  actor: AnnotationActor
): Promise<{ annotation: AnnotationView } | null> {
  if (!isOpenItem(created)) return null
  if ((created.versionId ?? null) === (doc.publishedVersionId ?? null)) return null
  const existing = await findDocumentAnnotation(session.organizationId, doc.id, created.id)
  return existing ? carryToCurrent(session, doc, existing, actor) : null
}

export async function carryToCurrent(
  session: AuthorizedSession,
  doc: Document,
  existing: AnnotationRecord,
  actor: AnnotationActor
): Promise<{ annotation: AnnotationView }> {
  if (existing.status !== 'open') {
    throw new UnprocessableError('Only an open Anmerkung goes on with the current Fassung.', {
      field: 'carryToCurrent',
      reason: 'not-open',
    })
  }
  if (isMeasureShape(existing.shape)) {
    throw new UnprocessableError('A measurement belongs to the Fassung it was measured on. Measure again on the current one.', {
      field: 'carryToCurrent',
      reason: 'measurement',
    })
  }
  if (isChangeItem(existing)) {
    throw new UnprocessableError('A change belongs to the comparison that found it, not to the Anmerkungen.', {
      field: 'carryToCurrent',
      reason: 'change',
    })
  }
  const replacing = await replacingDocumentOf(session, doc)
  if (replacing) return carryAcross(session, doc, existing, replacing, actor)
  const current = doc.publishedVersionId ?? null
  if ((existing.versionId ?? null) === current) return { annotation: await viewOf(session, doc, existing.id) }
  const model = existing.anchor === 'view' ? await readyModelOf(session, doc) : null
  const prepared = model ? await prepareViewCarry(session, existing.id, model.id) : null
  let carried: AnnotationViewpointRow | null = null
  const revision = { revision: { from: existing.versionId ?? null, to: current } }
  const updated = prepared
    ? await updateDocumentAnnotation(session.organizationId, doc.id, existing.id, 'open', revision, async (tx) => {
        carried = await insertCarriedView(tx, session, prepared, { doc, annotationId: existing.id })
      })
    : await updateDocumentAnnotation(session.organizationId, doc.id, existing.id, 'open', revision)
  if (!updated) throw conflict()
  if (prepared && carried) await carryPicture(prepared, doc, carried)
  announce(session, doc.id, [existing.id], 'updated', actor)
  markEvent(session, 'annotation_carried', doc.id, { way: 'in_place', by: actor.kind })
  return { annotation: await viewOf(session, doc, existing.id) }
}

async function carryAcross(
  session: AuthorizedSession,
  doc: Document,
  existing: AnnotationRecord,
  replacing: Document,
  actor: AnnotationActor
): Promise<{ annotation: AnnotationView }> {
  const target = await requireWritableDocument(session, replacing.id)
  if (existing.delegatedBy) {
    throw new UnprocessableError('Take the Anmerkung back from ' + PRODUCT_NAME + ' before it goes on with the new Fassung.', {
      field: 'carryToCurrent',
      reason: 'delegated',
    })
  }
  const assignee =
    existing.assigneeUserId && (await isAssignable(session, target, existing.assigneeUserId)) ? existing.assigneeUserId : null
  const mentions = await keepMentions(session, target, existing.body, existing.mentions, { agent: false, sharedWith: existing.sharedWith })
  if (existing.anchor === 'passage' && surfaceOf(target).kind !== 'text') {
    throw new UnprocessableError('An Anmerkung on a passage goes on only with a text file.', { field: 'carryToCurrent', reason: 'not-a-text' })
  }
  const model = existing.anchor === 'view' ? await readyModelOf(session, target) : null
  const prepared = model ? await prepareViewCarry(session, existing.id, model.id) : null
  const place = model || existing.anchor === 'passage' ? null : await placeOnReplacement(session, doc, target, existing)
  let carried: AnnotationViewpointRow | null = null
  const row = await carryAnnotationToDocument({
    organizationId: session.organizationId,
    source: existing,
    target: { documentId: target.id, versionId: target.publishedVersionId ?? null },
    values: { mentions, assigneeUserId: assignee },
    place,
    closedBy: session.userId,
    afterInsert: prepared
      ? async (tx, created) => {
          carried = await insertCarriedView(tx, session, prepared, { doc: target, annotationId: created.id })
        }
      : undefined,
  }).catch((error: unknown) => {
    if (error instanceof AlreadyCarriedError) throw conflict()
    return limitReached(error)
  })
  if (!row) throw conflict()
  if (prepared && carried) await carryPicture(prepared, target, carried)
  announce(session, doc.id, [existing.id], 'updated', actor)
  announce(session, target.id, [row.id], 'created', actor)
  markEvent(session, 'annotation_carried', doc.id, { way: 'across', by: actor.kind })
  traceSettled(session, existing.id, true)
  if (row.assigneeUserId) traceAssigned(session, target, row, null, actor)
  return { annotation: await viewOf(session, target, row.id) }
}
