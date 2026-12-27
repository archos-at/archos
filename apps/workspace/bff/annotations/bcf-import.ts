import 'server-only'
import { and, eq } from 'drizzle-orm'
import { captureServer } from '@/lib/analytics/posthog-server'
import { BadRequestError, UnprocessableError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { BcfArchiveError } from '@/lib/bcf/archive'
import type { BcfComment, BcfTopicRead, BcfViewpointRead } from '@/lib/bcf/model'
import { readBcf } from '@/lib/bcf/read'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { bcfImports, type BcfVersion } from '@/lib/db/schema/bcf-imports'
import { documentAnnotationReplies, documentAnnotations, type DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { internalRead } from '@/lib/documents/document-reader'
import { mayWriteDocument } from '@/lib/documents/may-open'
import { OFFICE_TIME_ZONE } from '@/lib/format'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { PERSON, requireWritableDocument } from './annotation-access'
import { announce } from './annotation-events'
import { traceAssigned, traceSet } from './annotation-notifications'
import { clip, dueOnOf, kindOf, statusOf, textOf, topicKey } from './bcf-map'
import { bcfBytesOf, type BcfSource } from './bcf-source'
import { BCF_SOURCE_WORD_KEYS, type BcfImportNote, type BcfImportResult, type BcfImportTopic, type BcfSourceWord } from './bcf-import-wire'
import { insertDocumentAnnotations, listDocumentAnnotations, type AnnotationRecord } from './repository'
import { updateAnnotation } from './service'
import { MAX_ANNOTATION_BODY, MAX_ANNOTATIONS_PER_DOCUMENT, MAX_REPLIES_PER_ANNOTATION, type AnnotationStatus } from './types'
import { newsOf } from './bcf-round-trip'
import { onlyPresent, presentGlobalIds, viewGlobalIds } from './viewpoint-carry'
import { insertViewpoint, viewpointsOf } from './viewpoint-repository'
import { admitSnapshot, storeSnapshot } from './viewpoint-service'
import { viewpointValues } from './viewpoint-values'
import { framedView, modelSourceOf } from './view-place'

type BcfImportOutcome = BcfImportTopic & { row?: DocumentAnnotationRow }

export const MAX_BCF_UPLOAD_BYTES = 64 * 1024 * 1024
/** One file brings at most as many topics as a document holds marks, and at most this many views per topic, the newest. */
export const MAX_BCF_TOPICS = MAX_ANNOTATIONS_PER_DOCUMENT
export const MAX_IMPORTED_VIEWS_PER_TOPIC = 10

type Assignable = ReadonlyMap<string, string>

interface Context {
  session: AuthorizedSession
  doc: Document
  modelId: string
  importId: string
  assignable: Assignable
  now: number
}

const emailKey = (value: string | null): string => (value ?? '').trim().toLowerCase()

async function assignableOf(session: AuthorizedSession, doc: Document, emails: readonly (string | null)[]): Promise<Assignable> {
  const wanted = new Set(emails.map(emailKey).filter((email) => email.includes('@')))
  if (wanted.size === 0) return new Map()
  const named = [...(await loadOrganizationDirectory(session.organizationId)).values()].filter((person) => wanted.has(emailKey(person.email)))
  const writers = await mayWriteDocument(session, doc, named.map((person) => person.userId))
  return new Map(named.filter((person) => writers.has(person.userId)).map((person) => [emailKey(person.email), person.userId]))
}

const presentIn = (context: Context, globalIds: readonly string[]) =>
  presentGlobalIds(context.modelId, context.session.organizationId, globalIds)

const withoutMissing = (viewpoint: BcfViewpointRead, present: ReadonlySet<string>): BcfViewpointRead => ({
  ...viewpoint,
  view: onlyPresent(viewpoint.view, present),
})

const viewIds = (viewpoint: BcfViewpointRead) => viewGlobalIds(viewpoint.view)

async function placedViews(context: Context, viewpoints: readonly BcfViewpointRead[], present: ReadonlySet<string>): Promise<BcfViewpointRead[]> {
  const source = modelSourceOf(context.session, context.doc, context.modelId)
  const placed = await Promise.all(
    viewpoints
      .map((viewpoint) => withoutMissing(viewpoint, present))
      .filter(framesSomething)
      .map(async (viewpoint) => {
        const view = await framedView(source, viewpoint.view)
        return view ? [{ ...viewpoint, view }] : []
      })
  )
  return placed.flat()
}

/** A view without a camera frames its selected elements, so it shows nothing once none of them is in the model. */
const framesSomething = (viewpoint: BcfViewpointRead): boolean =>
  Boolean(viewpoint.view.camera) || viewpoint.view.components.selection.length > 0

interface ReplyValues {
  body: string
  createdBy: string
  createdAt: Date
  sourceCommentGuid: string
  sourceAuthor: string | null
  sourceDate: Date | null
  cut: boolean
}

/** `before` places the reply that many milliseconds before the import's clock, so a thread keeps the file's order and nothing is dated ahead of now. */
function replyOf(comment: BcfComment, context: Context, before: number): ReplyValues | null {
  const { text, cut } = clip(comment.text, MAX_ANNOTATION_BODY)
  if (!text) return null
  return {
    body: text,
    createdBy: context.session.userId,
    createdAt: new Date(context.now + before),
    sourceCommentGuid: topicKey(comment.guid),
    sourceAuthor: comment.author?.trim().slice(0, 255) || null,
    sourceDate: comment.date,
    cut,
  }
}

async function insertReplies(tx: DbTransaction, context: Context, annotationId: string, replies: readonly ReplyValues[]): Promise<void> {
  if (replies.length === 0) return
  await tx
    .insert(documentAnnotationReplies)
    .values(
      replies.map((reply) => ({
        organizationId: context.session.organizationId,
        annotationId,
        authorKind: 'person' as const,
        body: reply.body,
        createdBy: reply.createdBy,
        createdAt: reply.createdAt,
        sourceCommentGuid: reply.sourceCommentGuid,
        importId: context.importId,
        importedBy: context.session.userId,
        sourceAuthor: reply.sourceAuthor,
        sourceDate: reply.sourceDate,
      }))
    )
    .onConflictDoNothing()
}

async function insertViews(tx: DbTransaction, context: Context, annotationId: string, viewpoints: readonly BcfViewpointRead[]) {
  const stored = []
  for (const [index, viewpoint] of viewpoints.entries()) {
    const row = await insertViewpoint(tx, {
      ...viewpointValues(viewpoint.view, {
        organizationId: context.session.organizationId,
        documentId: context.doc.id,
        annotationId,
        versionId: context.doc.publishedVersionId ?? null,
        createdBy: context.session.userId,
        origin: 'imported',
        sourceGuid: topicKey(viewpoint.guid),
      }),
      createdAt: new Date(context.now - (viewpoints.length - 1 - index)),
    })
    stored.push({ row, snapshot: viewpoint.snapshot })
  }
  return stored
}

async function storeSnapshots(context: Context, stored: Awaited<ReturnType<typeof insertViews>>): Promise<number> {
  let refused = 0
  for (const { row, snapshot } of stored) {
    if (!snapshot) continue
    const admitted = await admitSnapshot(snapshot.bytes)
    if (!admitted.ok) {
      refused += 1
      continue
    }
    await storeSnapshot(context.doc, row, admitted.snapshot).catch((error: unknown) => console.warn('[bcf import] a snapshot was not stored:', error))
  }
  return refused
}

function newestViews(viewpoints: readonly BcfViewpointRead[]): BcfViewpointRead[] {
  const seen = new Set<string>()
  const once = viewpoints.filter((viewpoint) => {
    const key = topicKey(viewpoint.guid)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return once.slice(-MAX_IMPORTED_VIEWS_PER_TOPIC)
}

function notesOnLostViewParts(viewpoints: readonly BcfViewpointRead[]): BcfImportNote[] {
  const cuts = viewpoints.map((viewpoint) => viewpoint.cuts)
  const total = (what: 'selection' | 'planes' | 'coloring') => cuts.reduce((sum, cut) => sum + cut[what], 0)
  const notes: BcfImportNote[] = []
  if (total('selection') > 0) notes.push({ key: 'selectionCut', count: total('selection') })
  if (total('planes') > 0) notes.push({ key: 'planesCut', count: total('planes') })
  if (total('coloring') > 0) notes.push({ key: 'cut', value: 'coloring', count: total('coloring') })
  if (cuts.some((cut) => cut.visibility)) notes.push({ key: 'cut', value: 'visibility' })
  if (cuts.some((cut) => cut.camera)) notes.push({ key: 'cut', value: 'camera' })
  const snapshot = cuts.findLast((cut) => cut.snapshot)?.snapshot
  if (snapshot) notes.push({ key: 'snapshot', value: snapshot })
  return notes
}

function notesOf(topic: BcfTopicRead, assigned: boolean, missing: number, cut: boolean): BcfImportNote[] {
  const notes: BcfImportNote[] = []
  if (topic.topicType && !kindOf(topic.topicType).exact) notes.push({ key: 'type', value: topic.topicType })
  if (topic.topicStatus && !statusOf(topic.topicStatus).exact) notes.push({ key: 'status', value: topic.topicStatus })
  if (topic.assignedTo && !assigned) notes.push({ key: 'assignee', value: topic.assignedTo })
  if (topic.dueDate && !dueOnOf(topic.dueDate, OFFICE_TIME_ZONE)) notes.push({ key: 'due', value: topic.dueDate })
  if (missing > 0) notes.push({ key: 'missing', count: missing })
  if (cut) notes.push({ key: 'cut' })
  if (topic.comments.length > MAX_REPLIES_PER_ANNOTATION) notes.push({ key: 'repliesCut', count: topic.comments.length - MAX_REPLIES_PER_ANNOTATION })
  return notes
}

const isSourceWord = (key: string): key is BcfSourceWord['key'] => (BCF_SOURCE_WORD_KEYS as readonly string[]).includes(key)

const wordsOf = (notes: readonly BcfImportNote[]): BcfSourceWord[] | null => {
  const words = notes.flatMap(({ key, value }) => (value !== undefined && isSourceWord(key) ? [{ key, value }] : []))
  return words.length > 0 ? words : null
}

async function createMark(topic: BcfTopicRead, context: Context): Promise<BcfImportOutcome> {
  const { session, doc } = context
  const kept = newestViews(topic.viewpoints)
  const ids = [...new Set(kept.flatMap(viewIds))]
  const present = await presentIn(context, ids)
  const viewpoints = await placedViews(context, kept, present)
  if (viewpoints.length === 0) return { guid: topic.guid, outcome: 'skipped', reason: 'no_view', notes: [] }
  const assignee = context.assignable.get(emailKey(topic.assignedTo)) ?? null
  const { title, body, cut } = textOf(topic.title, topic.description, 'BCF topic')
  const status = statusOf(topic.topicStatus).value
  const kind = kindOf(topic.topicType).value
  const comments = topic.comments.slice(0, MAX_REPLIES_PER_ANNOTATION)
  const replies = comments.flatMap((comment, index) => replyOf(comment, context, index - comments.length) ?? [])
  const notes = [
    ...notesOf(topic, assignee !== null, ids.length - present.size, cut || replies.some((reply) => reply.cut)),
    ...notesOnLostViewParts(viewpoints),
  ]
  const guid = topicKey(topic.guid)
  const closing = { status, closedBy: session.userId, closedAt: new Date(context.now) }

  let stored: Awaited<ReturnType<typeof insertViews>> = []
  const [row] = await insertDocumentAnnotations(
    {
      organizationId: session.organizationId,
      documentId: doc.id,
      versionId: doc.publishedVersionId ?? null,
      authorKind: 'person',
      createdBy: session.userId,
      marks: [
        {
          page: 1,
          shape: 'point',
          x: 0.5,
          y: 0.5,
          w: null,
          h: null,
          kind,
          title,
          body,
          basis: null,
          assigneeUserId: status === 'open' ? assignee : null,
          dueOn: dueOnOf(topic.dueDate, OFFICE_TIME_ZONE),
          anchor: 'view',
          sourceTopicGuid: guid,
          importId: context.importId,
          sourceAuthor: topic.creationAuthor?.trim().slice(0, 255) || null,
          sourceDate: topic.creationDate,
          sourceWords: wordsOf(notes),
        },
      ],
    },
    async (tx, [created]) => {
      stored = await insertViews(tx, context, created.id, viewpoints)
      await insertReplies(tx, context, created.id, replies)
      if (status !== 'open') {
        await tx
          .update(documentAnnotations)
          .set(closing)
          .where(and(eq(documentAnnotations.organizationId, session.organizationId), eq(documentAnnotations.id, created.id)))
      }
    }
  )
  const refused = await storeSnapshots(context, stored)
  if (refused > 0 && !notes.some((note) => note.key === 'snapshot')) notes.push({ key: 'snapshot', value: 'not_an_image' })
  const viewsLeftOut = topic.viewpoints.length - viewpoints.length + topic.viewpointsWithoutCamera
  if (viewsLeftOut > 0) notes.push({ key: 'viewsCut', count: viewsLeftOut })
  const closed = status === 'open' ? row : { ...row, ...closing }
  return { guid: topic.guid, outcome: 'created', annotationId: row.id, number: row.number, notes, assigneeUserId: row.assigneeUserId, row: closed }
}

async function updateMark(topic: BcfTopicRead, mark: AnnotationRecord, context: Context): Promise<BcfImportOutcome> {
  const { session, doc } = context
  const news = newsOf(topic, mark, await viewpointsOf(session.organizationId, mark.id))
  const room = Math.max(0, MAX_REPLIES_PER_ANNOTATION - mark.replies.length)
  const taken = news.comments.slice(0, room)
  const replies = taken.flatMap((comment, index) => replyOf(comment, context, index - taken.length) ?? [])
  const fresh = newestViews(news.viewpoints)
  const notes: BcfImportNote[] = replies.some((reply) => reply.cut) ? [{ key: 'cut' }] : []
  let stored: Awaited<ReturnType<typeof insertViews>> = []
  if (replies.length > 0 || fresh.length > 0) {
    const present = await presentIn(context, [...new Set(fresh.flatMap(viewIds))])
    const placed = await placedViews(context, fresh, present)
    notes.push(...notesOnLostViewParts(placed))
    await withTenant({ organizationId: session.organizationId }, () =>
      getDb().transaction(async (tx) => {
        await insertReplies(tx, context, mark.id, replies)
        if (placed.length > 0) stored = await insertViews(tx, context, mark.id, placed)
      })
    )
    if ((await storeSnapshots(context, stored)) > 0 && !notes.some((note) => note.key === 'snapshot')) notes.push({ key: 'snapshot', value: 'not_an_image' })
  }
  if (news.viewpoints.length > fresh.length) notes.push({ key: 'viewsCut', count: news.viewpoints.length - fresh.length })
  if (news.comments.length > room) notes.push({ key: 'repliesCut', count: news.comments.length - room })

  let statusChanged: Exclude<AnnotationStatus, 'proposed'> | null = null
  if (news.status && 'to' in news.status) {
    const to = news.status.to
    statusChanged = await updateAnnotation(session, doc.id, mark.id, { status: to, expectedStatus: mark.status }, { ...PERSON, fromBcfFile: true }).then(
      () => to,
      (error: unknown) => {
        console.warn('[bcf import] a status was not applied:', error)
        notes.push({ key: 'statusKept', value: topic.topicStatus ?? to })
        return null
      }
    )
  } else if (news.status) {
    notes.push({ key: 'statusKept', value: news.status.kept })
  }
  const changed = replies.length > 0 || stored.length > 0 || statusChanged !== null
  return {
    guid: topic.guid,
    outcome: changed ? 'updated' : 'unchanged',
    annotationId: mark.id,
    number: mark.number,
    notes,
    replies: replies.length,
    views: stored.length,
    status: statusChanged,
  }
}

const isVersion = (value: string | null): value is BcfVersion => value === '2.0' || value === '2.1' || value === '3.0'

export async function importAnnotationsBcf(
  session: AuthorizedSession,
  documentId: string,
  source: BcfSource,
  request?: Request
): Promise<BcfImportResult> {
  const doc = await requireWritableDocument(session, documentId)
  const model = await findBimModelByDocument(doc.id, session.organizationId, internalRead('reloaded'))
  if (!model) throw new UnprocessableError('Only a building model takes a BCF file.', { reason: 'not-a-model' })
  if (model.status !== 'ready') throw new UnprocessableError('The model is still being read. Import the BCF file once it is ready.', { reason: 'model-not-ready' })
  const upload = await bcfBytesOf(session, doc, source, MAX_BCF_UPLOAD_BYTES)
  if (upload.bytes.byteLength === 0) throw new BadRequestError('The BCF file is empty.')

  const read = (() => {
    try {
      return readBcf(upload.bytes)
    } catch (error) {
      if (error instanceof BcfArchiveError) throw new UnprocessableError('This is not a BCF file we can read safely.', { field: 'file', reason: error.reason })
      throw error
    }
  })()

  if (read.topics.length > MAX_BCF_TOPICS) {
    throw new UnprocessableError(`A BCF file can bring at most ${MAX_BCF_TOPICS} topics at once.`, { field: 'file', reason: 'too-many-topics' })
  }
  const marks = await listDocumentAnnotations(session.organizationId, doc.id)
  const byId = new Map(marks.map((mark) => [mark.id, mark]))
  const bySource = new Map(marks.flatMap((mark) => (mark.sourceTopicGuid ? [[mark.sourceTopicGuid, mark] as const] : [])))
  const assignable = await assignableOf(session, doc, read.topics.map((topic) => topic.assignedTo))
  const root = model.summary?.spatial
  const ifcProject = root?.ifcType === 'IfcProject' ? root.globalId : null
  const namedProjects = [...new Set(read.topics.flatMap((topic) => topic.files.map((file) => file.ifcProject).filter((value): value is string => Boolean(value))))]
  const otherModel = ifcProject !== null && namedProjects.length > 0 && !namedProjects.includes(ifcProject)

  const [batch] = await withTenant({ organizationId: session.organizationId }, () =>
    getDb()
      .insert(bcfImports)
      .values({
        organizationId: session.organizationId,
        documentId: doc.id,
        importedBy: session.userId,
        filename: clip(upload.name.trim() || 'file.bcfzip', 255).text,
        bcfVersion: isVersion(read.version) ? read.version : null,
      })
      .returning()
  )
  const context: Context = { session, doc, modelId: model.id, importId: batch.id, assignable, now: Date.now() }
  const outcomes: BcfImportOutcome[] = read.unread.map((entry) => ({ guid: entry.folder, outcome: 'failed', reason: entry.reason, notes: [] }))
  const seen = new Set<string>()

  try {
    for (const topic of read.topics) {
      const key = topicKey(topic.guid)
      if (seen.has(key)) {
        outcomes.push({ guid: topic.guid, outcome: 'skipped', reason: 'duplicate_in_file', notes: [] })
        continue
      }
      seen.add(key)
      context.now = Date.now()
      const existing = byId.get(key) ?? bySource.get(key)
      try {
        if (existing && existing.anchor === 'view') outcomes.push(await updateMark(topic, existing, context))
        else if (existing) outcomes.push({ guid: topic.guid, outcome: 'skipped', reason: 'not_on_a_view', notes: [] })
        else if (topic.viewpoints.length === 0) outcomes.push({ guid: topic.guid, outcome: 'skipped', reason: 'no_view', notes: [] })
        else outcomes.push(await createMark(topic, context))
      } catch (error) {
        console.error('[bcf import] a topic failed:', error)
        outcomes.push({ guid: topic.guid, outcome: 'failed', reason: 'error', notes: [] })
      }
    }
  } finally {
    await finish(session, doc, batch.id, read.version, outcomes, request)
  }

  return {
    importId: batch.id,
    version: read.version,
    otherModel,
    topics: outcomes.map(({ row: _row, ...outcome }) => outcome),
    counts: countsOf(outcomes),
  }
}

function countsOf(outcomes: readonly BcfImportOutcome[]): BcfImportResult['counts'] {
  const count = (outcome: BcfImportOutcome['outcome']) => outcomes.filter((entry) => entry.outcome === outcome).length
  return { created: count('created'), updated: count('updated'), unchanged: count('unchanged'), skipped: count('skipped'), failed: count('failed') }
}

async function finish(
  session: AuthorizedSession,
  doc: Document,
  importId: string,
  version: string | null,
  outcomes: readonly BcfImportOutcome[],
  request?: Request
): Promise<void> {
  const counts = countsOf(outcomes)
  await withTenant({ organizationId: session.organizationId }, () =>
    getDb()
      .update(bcfImports)
      .set({ counts: { ...counts, topics: outcomes.length } })
      .where(and(eq(bcfImports.organizationId, session.organizationId), eq(bcfImports.id, importId)))
  ).catch((error: unknown) => console.warn('[bcf import] the counts were not kept:', error))

  const created = outcomes.flatMap((entry) => (entry.outcome === 'created' && entry.row ? [entry.row] : []))
  const touched = outcomes.flatMap((entry) => (entry.annotationId && entry.outcome !== 'unchanged' ? [entry.annotationId] : []))
  if (touched.length > 0) announce(session, doc.id, touched, 'created', PERSON)
  for (const row of created) if (row.assigneeUserId) traceAssigned(session, doc, row, null, PERSON)
  const open = created.filter((row) => row.status === 'open')
  if (open.length > 0) traceSet(session, doc, 'created', open.map((row) => ({ ...row, toldOtherwise: [row.assigneeUserId] })))

  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.annotations.bcf_imported',
    targetType: 'document',
    targetId: doc.id,
    metadata: {
      version: version ?? 'unknown',
      importId,
      topicCount: outcomes.length,
      createdCount: counts.created,
      updatedCount: counts.updated,
      unchangedCount: counts.unchanged,
      skippedCount: counts.skipped,
      failedCount: counts.failed,
    },
    request,
  }).catch((error: unknown) => console.warn('[bcf import] the audit event was not recorded:', error))
  captureServer({
    event: 'annotations_bcf_imported',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { document_id: doc.id, version: version ?? 'unknown', topics: outcomes.length, ...counts },
  })
}
