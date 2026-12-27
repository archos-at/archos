import 'server-only'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { AGENT_KIND } from '@/lib/agent-kind'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import { nextOffsetCursor, offsetPageOf } from '@/lib/api/offset-page'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PRODUCT_NAME } from '@/lib/brand'
import type { Document } from '@/lib/db/schema/documents'
import type { PlanDrawingRow } from '@/lib/db/schema/plan-drawings'
import { readSketchScene } from '@/lib/diagrams/sketch-fence'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import { hasPages } from '@/lib/documents/file-surface'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { currentTitleBlock } from '@/lib/documents/revision-title-block'
import { ISSUED_STATES, listIssuedRevisions } from '@/lib/documents/sheet-revisions-repository'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import type { DocumentReader } from '@/lib/documents/visibility'
import { isUuid } from '@/lib/ids'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { copyDrawings, deleteDrawing, findDrawing, insertDrawing, listDrawings, replaceOwnDrawings, versionsWithDrawings, type DrawnOn } from './repository'
import type {
  CopiedDrawings,
  CopyDrawingsRequest,
  DrawingsResponse,
  DrawingView,
  DrawnVersion,
  DrawRequest,
  ListDrawingsQuery,
  SaveDrawingRequest,
  StoredElement,
} from './wire'

type Names = ReadonlyMap<string, { name: string }>

const noVersion = () => new UnprocessableError('Only a file with pages and a version can be drawn on.', { field: 'document', reason: 'not-a-plan' })

export async function placeOf(session: AuthorizedSession, doc: Document, versionId: string | undefined): Promise<DrawnOn | null> {
  const at = versionId ?? doc.publishedVersionId ?? null
  if (!at || !hasPages(doc)) return null
  if (at !== doc.publishedVersionId) {
    const version = await findDocumentVersion(at, doc.id, session.organizationId)
    if (!version || !(ISSUED_STATES as readonly string[]).includes(version.state)) {
      throw new UnprocessableError('That version is not one of this document.', { field: 'versionId', reason: 'not-this-document' })
    }
  }
  return { organizationId: session.organizationId, documentId: doc.id, versionId: at }
}

async function placeToDraw(session: AuthorizedSession, documentId: string, versionId: string | undefined): Promise<DrawnOn> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  const at = await placeOf(session, doc, versionId)
  if (!at) throw noVersion()
  return at
}

const mayDelete = (row: PlanDrawingRow, userId: string, mayDraw: boolean) => mayDraw && (row.createdBy === userId || row.authorKind === AGENT_KIND)

function viewOf(row: PlanDrawingRow, session: AuthorizedSession, names: Names, mayDraw: boolean): DrawingView {
  const byAgent = row.authorKind === AGENT_KIND
  return {
    id: row.id,
    versionId: row.versionId,
    page: row.page,
    form: row.form,
    elements: row.elements,
    title: row.title,
    authorKind: row.authorKind,
    createdBy: row.createdBy,
    authorName: byAgent ? PRODUCT_NAME : (names.get(row.createdBy)?.name ?? null),
    mine: !byAgent && row.createdBy === session.userId,
    mayDelete: mayDelete(row, session.userId, mayDraw),
    copied: row.copiedFromId !== null,
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** The Index printed on a version that nobody stamped yet; only the current version of a document can still be read. */
async function printedIndex(session: AuthorizedSession, doc: Document, version: { documentId: string; versionId: string }): Promise<string | null> {
  const drawn = version.documentId === doc.id ? doc : await getAccessibleDocument(session, version.documentId, 'read').catch(() => null)
  if (drawn?.publishedVersionId !== version.versionId) return null
  return (await currentTitleBlock(session, drawn, await listIssuedRevisions(session.organizationId, drawn.id))).reading.code
}

/** The versions of this plan and of the plans it replaced that somebody drew on, this plan's first. */
export async function drawnVersions(session: AuthorizedSession, doc: Document, reader: DocumentReader, names: Names): Promise<DrawnVersion[]> {
  const links = (await loadRevisionLinks(session, [doc], reader)).get(doc.id)
  const lineage = [...new Set([doc.id, ...[...(links?.supersedes ?? []), ...(links?.history ?? [])].map((older) => older.id)])]
  const rows = await versionsWithDrawings(session.organizationId, lineage, reader)
  const indexes = new Map(
    await Promise.all(rows.filter((row) => !row.code).map(async (row) => [row.versionId, await printedIndex(session, doc, row)] as const))
  )
  return rows
    .sort((a, b) => lineage.indexOf(a.documentId) - lineage.indexOf(b.documentId) || b.number - a.number)
    .map(({ people, byAgent, ...version }) => ({
      ...version,
      code: version.code ?? indexes.get(version.versionId) ?? null,
      current: version.versionId === doc.publishedVersionId,
      authors: [...people.flatMap((id) => names.get(id)?.name ?? []), ...(byAgent ? [PRODUCT_NAME] : [])],
    }))
}

export async function listPlanDrawings(session: AuthorizedSession, documentId: string, query: ListDrawingsQuery = {}): Promise<DrawingsResponse> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const at = await placeOf(session, doc, query.versionId)
  if (!at) return { documentId: doc.id, versionId: null, mayDraw: false, drawings: [], nextCursor: null, versions: [] }
  const reader = await shelfReaderFor(session, doc)
  const window = offsetPageOf(query)
  const [rows, mayDraw, names] = await Promise.all([
    listDrawings(at, reader, window, query.page),
    canWriteDocument(session, doc.id),
    loadOrganizationDirectory(session.organizationId),
  ])
  return {
    documentId: doc.id,
    versionId: at.versionId,
    mayDraw,
    drawings: rows.slice(0, window.limit).map((row) => viewOf(row, session, names, mayDraw)),
    nextCursor: nextOffsetCursor(window, rows.length),
    versions: await drawnVersions(session, doc, reader, names),
  }
}

const authorOf = (session: AuthorizedSession) => ({
  authorKind: actingReaderIsAgent() ? AGENT_KIND : ('person' as const),
  createdBy: session.userId,
})

function announce(session: AuthorizedSession, documentId: string, action: 'saved' | 'drawn' | 'copied' | 'deleted', drawings: number): void {
  const { authorKind } = authorOf(session)
  void publishToDocumentRoom(documentId, {
    kind: 'drawings.changed',
    actor: { peerId: null, userId: session.userId, name: authorKind === AGENT_KIND ? PRODUCT_NAME : (session.name ?? session.email), kind: authorKind },
  })
  captureServer({
    event: 'plan_drawing_changed',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { document_id: documentId, action, by: authorKind, drawings },
  })
}

const seen = async (session: AuthorizedSession, row: PlanDrawingRow) => viewOf(row, session, await loadOrganizationDirectory(session.organizationId), true)

export async function saveOwnDrawing(session: AuthorizedSession, documentId: string, body: SaveDrawingRequest): Promise<{ drawing: DrawingView | null }> {
  if (actingReaderIsAgent()) throw new ForbiddenError('A person’s own drawing is theirs to change; draw one of your own.')
  const at = await placeToDraw(session, documentId, body.versionId)
  const saved = await replaceOwnDrawings(at, { page: body.page, userId: session.userId, elements: body.elements as StoredElement[], replaces: body.replaces })
  if (saved === 'conflict') {
    throw new ConflictError('Your drawing on this page was changed somewhere else a moment ago.', { field: 'replaces', reason: 'drawing-changed' })
  }
  announce(session, at.documentId, 'saved', saved ? 1 : 0)
  return { drawing: saved && (await seen(session, saved)) }
}

export async function drawOnPlan(session: AuthorizedSession, documentId: string, body: DrawRequest): Promise<{ drawing: DrawingView }> {
  const scene = readSketchScene(body.elements)
  if (!scene.ok) throw new UnprocessableError('These elements cannot be drawn.', { field: 'elements', reason: scene.refusal })
  const at = await placeToDraw(session, documentId, body.versionId)
  const row = await insertDrawing({ ...at, ...authorOf(session), page: body.page, form: 'skeleton', elements: scene.elements, title: body.title ?? null })
  announce(session, at.documentId, 'drawn', 1)
  return { drawing: await seen(session, row) }
}

export async function copyPlanDrawings(session: AuthorizedSession, documentId: string, body: CopyDrawingsRequest): Promise<CopiedDrawings> {
  const at = await placeToDraw(session, documentId, body.versionId)
  const source = await placeOf(session, await getAccessibleDocument(session, body.from.documentId, 'read'), body.from.versionId)
  if (!source) throw noVersion()
  if (source.versionId === at.versionId) {
    throw new UnprocessableError('These drawings are on that version already.', { field: 'from', reason: 'same-version' })
  }
  const copied = await copyDrawings(source, at, authorOf(session))
  if (copied > 0) announce(session, at.documentId, 'copied', copied)
  return { copied }
}

export async function deletePlanDrawing(session: AuthorizedSession, documentId: string, drawingId: string): Promise<void> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  const row = isUuid(drawingId) ? await findDrawing(session.organizationId, doc.id, drawingId) : null
  if (!row) throw new NotFoundError()
  const theirs = actingReaderIsAgent() ? row.authorKind === AGENT_KIND : mayDelete(row, session.userId, true)
  if (!theirs) throw new ForbiddenError('Only the person who drew this can remove it.')
  await deleteDrawing(row)
  announce(session, doc.id, 'deleted', 1)
}
