import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { type AnnotationActor, requireWritableDocument } from './annotation-access'
import { conflict } from './annotation-errors'
import { announce, markEvent } from './annotation-events'
import { viewOf } from './annotation-views'
import { undoAcross, undoInPlace } from './carry-repository'
import { carryUndoable } from './carry-wire'
import type { AnnotationRecord } from './repository'
import type { AnnotationView } from './types'

const refused = (message: string, reason: string) => new UnprocessableError(message, { field: 'undoCarry', reason })

/** „Rückgängig“ on a row a new Fassung carried: the Anmerkung goes back where it was, and that Fassung does not take it again (ADR-0218). */
export async function undoCarry(
  session: AuthorizedSession,
  doc: Document,
  existing: AnnotationRecord,
  actor: AnnotationActor
): Promise<{ annotation: AnnotationView }> {
  if (!existing.carryPlace || existing.status !== 'open') {
    throw refused('Only an open Anmerkung a new Fassung carried goes back.', 'not-carried')
  }
  if (existing.carryBefore) {
    if (!(await undoInPlace(existing))) throw conflict()
    announce(session, doc.id, [existing.id], 'updated', actor)
    markEvent(session, 'annotation_carry_undone', doc.id, { way: 'in_place', by: actor.kind })
    return { annotation: await viewOf(session, doc, existing.id) }
  }
  const sourceId = existing.carriedFromId
  if (!sourceId || !existing.carriedFrom) throw refused('Only an open Anmerkung a new Fassung carried goes back.', 'not-carried')
  if (!carryUndoable(existing)) throw refused('Someone answered it on this Fassung; it stays here.', 'answered')
  const source = await requireWritableDocument(session, existing.carriedFrom.documentId)
  if (!(await undoAcross(existing, sourceId))) throw conflict()
  announce(session, doc.id, [existing.id], 'deleted', actor)
  announce(session, source.id, [sourceId], 'updated', actor)
  markEvent(session, 'annotation_carry_undone', source.id, { way: 'across', by: actor.kind })
  return { annotation: await viewOf(session, source, sourceId) }
}
