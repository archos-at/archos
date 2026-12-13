import 'server-only'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { isUniqueViolation } from '@/lib/db/errors'
import type { DbTransaction } from '@/lib/db/executor'
import {
  anmerkungRows,
  documentAnnotationReplies,
  documentAnnotations,
  numbersTakenOf,
  type DocumentAnnotationReplyRow,
  type DocumentAnnotationRow,
} from '@/lib/db/schema/document-annotations'
import { annotationNumberFloors } from '@/lib/db/schema/annotation-number-floors'
import { documentVersions } from '@/lib/db/schema/document-versions'
import type { AnnotationPhotoRow } from '@/lib/db/schema/annotation-photos'
import { listMessagePhotos } from '@/lib/annotation-photos/repository'
import { documents } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import {
  isChangeItem,
  LIVE_ANNOTATION_STATUSES,
  MAX_ANNOTATIONS_PER_DOCUMENT,
  MAX_REPLIES_PER_ANNOTATION,
  type AnnotationAuthor,
  type AnnotationKind,
  type AnnotationShape,
  type AnnotationStatus,
  type ChangeFacts,
  type DoneHow,
  type MarkMention,
  type MarkTally,
} from './types'
import { isAgentKind } from '@/lib/agent-kind'
import type { FindingState } from './finding'
import type { KeptReading, PagePoint } from './measure-shapes'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { AnnotationAnchor } from './viewpoint-wire'
import type { BcfSourceWord } from './bcf-import-wire'
import { latestViewpoints } from './viewpoint-repository'
import { numbersAfter } from './anmerkung-numbers'
import { listNotes, listReplies } from './thread-reads'
import { requireStillCurrent } from './version-guard'

export interface CarryLink {
  annotationId: string
  documentId: string
  number: number
}

export interface AnnotationRecord extends DocumentAnnotationRow {
  revisionNumber: number | null
  replies: DocumentAnnotationReplyRow[]
  /** Who noted it, for a change. */
  notes?: { personId: string; notedAt: Date }[]
  /** The photos of its messages: the annotation's own and each reply's (`replyId`). */
  photos?: AnnotationPhotoRow[]
  carriedFrom?: CarryLink | null
  carriedTo?: CarryLink | null
  viewpoint?: AnnotationViewpointRow | null
}

export const carriedSource = alias(documentAnnotations, 'carried_source')
export const carriedCopy = alias(documentAnnotations, 'carried_copy')

export const selection = {
  row: documentAnnotations,
  revisionNumber: documentVersions.versionNumber,
  fromId: carriedSource.id,
  fromDocumentId: carriedSource.documentId,
  fromNumber: carriedSource.number,
  toId: carriedCopy.id,
  toDocumentId: carriedCopy.documentId,
  toNumber: carriedCopy.number,
}

export type SelectedRow = {
  row: DocumentAnnotationRow
  revisionNumber: number | null
  fromId: string | null
  fromDocumentId: string | null
  fromNumber: number | null
  toId: string | null
  toDocumentId: string | null
  toNumber: number | null
}

const linkOf = (id: string | null, documentId: string | null, number: number | null): CarryLink | null =>
  id && documentId && number !== null ? { annotationId: id, documentId, number: Number(number) } : null

export async function withThreads(organizationId: string, rows: SelectedRow[]): Promise<AnnotationRecord[]> {
  const ids = rows.map(({ row }) => row.id)
  const changes = rows.filter(({ row }) => row.kind === 'change').map(({ row }) => row.id)
  const views = rows.filter(({ row }) => row.anchor === 'view').map(({ row }) => row.id)
  const [threads, notes, photos, viewpoints] = await Promise.all([
    listReplies(organizationId, ids),
    listNotes(organizationId, changes),
    listMessagePhotos(organizationId, ids),
    latestViewpoints(organizationId, views),
  ])
  return rows.map(({ row, revisionNumber, ...links }) => ({
    ...row,
    revisionNumber: revisionNumber === null ? null : Number(revisionNumber),
    replies: threads.get(row.id) ?? [],
    notes: notes.get(row.id) ?? [],
    photos: photos.filter((photo) => photo.annotationId === row.id),
    carriedFrom: linkOf(links.fromId, links.fromDocumentId, links.fromNumber),
    carriedTo: linkOf(links.toId, links.toDocumentId, links.toNumber),
    viewpoint: viewpoints.get(row.id) ?? null,
  }))
}

export const carryJoins = (organizationId: string) => ({
  source: and(eq(carriedSource.id, documentAnnotations.carriedFromId), eq(carriedSource.organizationId, organizationId)),
  copy: and(eq(carriedCopy.carriedFromId, documentAnnotations.id), eq(carriedCopy.organizationId, organizationId), eq(carriedCopy.carryUndone, false)),
})

export async function listDocumentAnnotations(
  organizationId: string,
  documentId: string
): Promise<AnnotationRecord[]> {
  const db = getDb()
  const joins = carryJoins(organizationId)
  const rows = await withTenant({ organizationId }, () =>
    db
      .select(selection)
      .from(documentAnnotations)
      .leftJoin(documentVersions, eq(documentVersions.id, documentAnnotations.versionId))
      .leftJoin(carriedSource, joins.source)
      .leftJoin(carriedCopy, joins.copy)
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId)
        )
      )
      .orderBy(asc(sql`${documentAnnotations.kind} = 'change'`), asc(documentAnnotations.number))
      .limit(2 * MAX_ANNOTATIONS_PER_DOCUMENT)
  )
  return withThreads(organizationId, rows)
}

export async function tallyLiveMarks(
  organizationId: string,
  documentIds: readonly string[],
  reader: DocumentReader,
  readerUserId: string
): Promise<Map<string, MarkTally>> {
  if (documentIds.length === 0) return new Map()
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        documentId: documentAnnotations.documentId,
        open: sql<number | string>`count(*) filter (where ${documentAnnotations.status} = 'open')`,
        proposed: sql<number | string>`count(*) filter (where ${documentAnnotations.status} = 'proposed')`,
        forYou: sql<number | string>`count(*) filter (where ${documentAnnotations.status} = 'open' and ${documentAnnotations.assigneeUserId} = ${readerUserId})`,
      })
      .from(documentAnnotations)
      .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documents.organizationId, organizationId),
          inArray(documentAnnotations.documentId, [...documentIds]),
          inArray(documentAnnotations.status, [...LIVE_ANNOTATION_STATUSES]),
          anmerkungRows(),
          documentVisibleTo(reader)
        )
      )
      .groupBy(documentAnnotations.documentId)
      .limit(documentIds.length)
  )
  return new Map(
    rows.map((row) => [
      row.documentId,
      { open: Number(row.open), proposed: Number(row.proposed), forYou: Number(row.forYou) },
    ])
  )
}

export interface FindingSibling {
  annotationId: string
  documentId: string
  number: number
  page: number
  findingGroupId: string
}

export const MAX_FINDING_SIBLINGS = 200

export async function listFindingSiblings(
  organizationId: string,
  groups: readonly string[]
): Promise<FindingSibling[]> {
  if (groups.length === 0) return []
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        annotationId: documentAnnotations.id,
        documentId: documentAnnotations.documentId,
        number: documentAnnotations.number,
        page: documentAnnotations.page,
        findingGroupId: documentAnnotations.findingGroupId,
      })
      .from(documentAnnotations)
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          inArray(documentAnnotations.findingGroupId, [...groups]),
          sql`NOT EXISTS (SELECT 1 FROM document_annotations later WHERE later.carried_from_id = ${documentAnnotations.id} AND later.organization_id = ${organizationId} AND NOT later.carry_undone)`
        )
      )
      .orderBy(asc(documentAnnotations.createdAt), asc(documentAnnotations.number))
      .limit(MAX_FINDING_SIBLINGS)
  )
  return rows.flatMap((row) => (row.findingGroupId ? [{ ...row, number: Number(row.number), page: Number(row.page), findingGroupId: row.findingGroupId }] : []))
}

export async function findDocumentAnnotation(
  organizationId: string,
  documentId: string,
  annotationId: string
): Promise<AnnotationRecord | null> {
  const db = getDb()
  const joins = carryJoins(organizationId)
  const rows = await withTenant({ organizationId }, () =>
    db
      .select(selection)
      .from(documentAnnotations)
      .leftJoin(documentVersions, eq(documentVersions.id, documentAnnotations.versionId))
      .leftJoin(carriedSource, joins.source)
      .leftJoin(carriedCopy, joins.copy)
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.documentId, documentId),
          eq(documentAnnotations.id, annotationId)
        )
      )
      .limit(1)
  )
  const [record] = await withThreads(organizationId, rows)
  return record ?? null
}

export interface NewAnnotationValues extends Partial<Pick<DocumentAnnotationRow, 'answerMessageId'>> {
  page: number
  shape: AnnotationShape
  x: number
  y: number
  w: number | null
  h: number | null
  points?: PagePoint[] | null
  reading?: KeptReading | null
  kind: AnnotationKind
  body: string
  mentions?: MarkMention[]
  basis: string | null
  assigneeUserId: string | null
  dueOn: string | null
  finding?: FindingState | null
  findingGroupId?: string | null
  findingSubject?: string | null
  title?: string | null
  sharedWith?: string[]
  change?: ChangeFacts | null
  foundIn?: string | null
  foundAt?: number | null
  anchor?: AnnotationAnchor
  sourceTopicGuid?: string | null
  importId?: string | null
  sourceAuthor?: string | null
  sourceDate?: Date | null
  sourceWords?: BcfSourceWord[] | null
}

export interface NewAnnotationsInput {
  organizationId: string
  documentId: string
  versionId: string | null
  authorKind: AnnotationAuthor
  createdBy: string
  acceptedBy?: string | null
  marks: readonly NewAnnotationValues[]
  checkedVersionId?: string | null
}

export class AnnotationLimitReachedError extends Error {}

export async function insertDocumentAnnotations(
  input: NewAnnotationsInput,
  afterInsert?: InTransaction<DocumentAnnotationRow[]>
): Promise<DocumentAnnotationRow[]> {
  const db = getDb()
  const acceptedBy = isAgentKind(input.authorKind) ? (input.acceptedBy ?? null) : null
  const status: AnnotationStatus = isAgentKind(input.authorKind) && !acceptedBy ? 'proposed' : 'open'
  const acceptance = acceptedBy ? { acceptedBy, acceptedAt: new Date() } : {}
  return withTenant({ organizationId: input.organizationId }, () =>
    db.transaction(async (tx) => {
      await lockNumbersOf(tx, input.documentId)
      if (input.checkedVersionId !== undefined) {
        const [doc] = await tx
          .select({ current: documents.publishedVersionId })
          .from(documents)
          .where(and(eq(documents.id, input.documentId), eq(documents.organizationId, input.organizationId)))
          .for('share')
        requireStillCurrent(doc?.current ?? null, input.checkedVersionId)
      }
      const taken = await numbersTakenIn(tx, input.organizationId, input.documentId)
      const numberOf = numbersAfter(taken, input.marks, MAX_ANNOTATIONS_PER_DOCUMENT)
      if (numberOf === 'limit') throw new AnnotationLimitReachedError()
      const rows = await tx
        .insert(documentAnnotations)
        .values(
          input.marks.map((mark) => ({
            ...mark,
            organizationId: input.organizationId,
            documentId: input.documentId,
            versionId: input.versionId,
            authorKind: input.authorKind,
            createdBy: input.createdBy,
            ...(isChangeItem(mark) ? { status: 'open' as const } : { status, ...acceptance }),
            number: numberOf(mark),
          }))
        )
        .returning()
      await afterInsert?.(tx, rows)
      return rows
    })
  )
}

const lockNumbersOf = (tx: DbTransaction, documentId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`document_annotations:${documentId}`}, 0))`)

async function numbersTakenIn(tx: DbTransaction, organizationId: string, documentId: string, carried = 0) {
  const [taken] = await tx
    .select({ ...numbersTakenOf(documentId), carriedTaken: sql<boolean | null>`bool_or(${documentAnnotations.number} = ${carried})` })
    .from(documentAnnotations)
    .where(and(eq(documentAnnotations.organizationId, organizationId), eq(documentAnnotations.documentId, documentId)))
  return taken
}

export async function raiseNumberFloor(tx: DbTransaction, organizationId: string, documentId: string, floor: number): Promise<void> {
  if (floor <= 0) return
  const set = { floor: sql`greatest(${annotationNumberFloors.floor}, excluded.floor)`, updatedAt: new Date() }
  await tx.insert(annotationNumberFloors).values({ documentId, organizationId, floor }).onConflictDoUpdate({ target: annotationNumberFloors.documentId, set })
}

async function keepNumbersAbove(tx: DbTransaction, organizationId: string, replaced: string, replacing: string): Promise<void> {
  const taken = await numbersTakenIn(tx, organizationId, replaced)
  await raiseNumberFloor(tx, organizationId, replacing, Number(taken?.anmerkung ?? 0))
}

export async function keepNumbersAboveReplaced(organizationId: string, replaced: string, replacing: string): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await lockNumbersOf(tx, replacing)
      await keepNumbersAbove(tx, organizationId, replaced, replacing)
    })
  )
}

export class AlreadyCarriedError extends Error {}

export async function carryAnnotationToDocument(input: {
  organizationId: string
  source: DocumentAnnotationRow
  target: { documentId: string; versionId: string | null }
  values: Pick<NewAnnotationValues, 'mentions' | 'assigneeUserId'>
  place?: { page: number; x: number; y: number; w: number | null; h: number | null } | null
  closedBy: string
  afterInsert?: InTransaction<DocumentAnnotationRow>
}): Promise<DocumentAnnotationRow | null> {
  const { organizationId, source, target } = input
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .transaction(async (tx) => {
        await lockNumbersOf(tx, target.documentId)
        await keepNumbersAbove(tx, organizationId, source.documentId, target.documentId)
        const taken = await numbersTakenIn(tx, organizationId, target.documentId, source.number)
        const numberOf = numbersAfter(taken, [source], MAX_ANNOTATIONS_PER_DOCUMENT)
        if (numberOf === 'limit') throw new AnnotationLimitReachedError()
        const now = new Date()
        const [closed] = await tx
          .update(documentAnnotations)
          .set({ status: 'resolved', closedBy: input.closedBy, closedAt: now, updatedAt: now })
          .where(
            and(
              eq(documentAnnotations.organizationId, organizationId),
              eq(documentAnnotations.documentId, source.documentId),
              eq(documentAnnotations.id, source.id),
              eq(documentAnnotations.status, 'open'),
              isNull(documentAnnotations.delegatedBy)
            )
          )
          .returning({ id: documentAnnotations.id })
        if (!closed) return null
        const topic = await topicKeptByCarry(tx, organizationId, source, target.documentId)
        const [row] = await tx
          .insert(documentAnnotations)
          .values({
            organizationId,
            documentId: target.documentId,
            versionId: target.versionId,
            number: taken?.carriedTaken ? numberOf(source) : source.number,
            ...(input.place ?? { page: source.page, x: source.x, y: source.y, w: source.w, h: source.h }),
            shape: source.shape,
            anchor: source.anchor,
            kind: source.kind,
            body: source.body,
            mentions: input.values.mentions ?? [],
            basis: source.basis,
            finding: source.finding,
            findingGroupId: source.findingGroupId,
            findingSubject: source.findingSubject,
            authorKind: source.authorKind,
            status: 'open',
            assigneeUserId: input.values.assigneeUserId,
            dueOn: source.dueOn,
            createdBy: source.createdBy,
            acceptedBy: source.acceptedBy,
            acceptedAt: source.acceptedAt,
            carriedFromId: source.id,
            sourceAuthor: source.sourceAuthor,
            sourceDate: source.sourceDate,
            sourceWords: source.sourceWords,
            ...topic,
          })
          .returning()
        if (row && input.afterInsert) await input.afterInsert(tx, row)
        return row
      })
      .catch((error: unknown) => {
        if (isUniqueViolation(error, 'uniq_document_annotations_carried_from')) throw new AlreadyCarriedError()
        throw error
      })
  )
}

async function topicKeptByCarry(tx: DbTransaction, organizationId: string, source: DocumentAnnotationRow, documentId: string) {
  const guid = source.sourceTopicGuid ?? (source.anchor === 'view' ? source.id : null)
  if (!guid) return { sourceTopicGuid: null, importId: null }
  const [taken] = await tx
    .select({ id: documentAnnotations.id })
    .from(documentAnnotations)
    .where(and(eq(documentAnnotations.organizationId, organizationId), eq(documentAnnotations.documentId, documentId), eq(documentAnnotations.sourceTopicGuid, guid)))
    .limit(1)
  return taken ? { sourceTopicGuid: null, importId: null } : { sourceTopicGuid: guid, importId: source.importId }
}

export interface AnnotationChanges {
  kind?: AnnotationKind
  body?: string
  mentions?: MarkMention[]
  basis?: string | null
  assigneeUserId?: string | null
  dueOn?: string | null
  finding?: FindingState | null
  findingGroupId?: string | null
  findingSubject?: string | null
  title?: string | null
  sharedWith?: string[]
  done?:
    | { doneBy: string; doneAt: Date; doneHow: DoneHow | null; doneIn: string | null; sentAt: null }
    | { doneBy: null; doneAt: null; doneHow: null; doneIn: null; sentAt: null }
  transition?: {
    status: AnnotationStatus
    acceptedBy?: string
    acceptedAt?: Date
    closedBy: string | null
    closedAt: Date | null
    doneBy?: null
    doneAt?: null
    doneHow?: null
    doneIn?: null
    sentAt?: null
    setAsideReason?: null
    setAsideNote?: null
  }
  delegation?: { delegatedBy: string; delegatedAt: Date } | { delegatedBy: null; delegatedAt: null }
  revision?: { from: string | null; to: string | null }
}

export type InTransaction<T> = (tx: DbTransaction, row: T) => Promise<void>

export async function updateDocumentAnnotation(
  organizationId: string,
  documentId: string,
  annotationId: string,
  expectedStatus: AnnotationStatus,
  changes: AnnotationChanges,
  afterUpdate?: InTransaction<DocumentAnnotationRow>
): Promise<DocumentAnnotationRow | null> {
  const { transition, delegation, revision: revision, done, ...fields } = changes
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .update(documentAnnotations)
        .set({
          ...fields,
          ...(done ?? {}),
          ...(transition ?? {}),
          ...(delegation ?? {}),
          ...(revision ? { versionId: revision.to } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(documentAnnotations.organizationId, organizationId),
            eq(documentAnnotations.documentId, documentId),
            eq(documentAnnotations.id, annotationId),
            eq(documentAnnotations.status, expectedStatus),
            ...(revision ? [sql`${documentAnnotations.versionId} IS NOT DISTINCT FROM ${revision.from}`] : [])
          )
        )
        .returning()
      if (row && afterUpdate) await afterUpdate(tx, row)
      return row ?? null
    })
  )
}

export async function deleteDocumentAnnotation(
  organizationId: string,
  documentId: string,
  annotationId: string,
  beforeDelete?: (tx: DbTransaction) => Promise<void>
): Promise<boolean> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      await beforeDelete?.(tx)
      return tx
        .delete(documentAnnotations)
        .where(
          and(
            eq(documentAnnotations.organizationId, organizationId),
            eq(documentAnnotations.documentId, documentId),
            eq(documentAnnotations.id, annotationId)
          )
        )
        .returning({ id: documentAnnotations.id })
    })
  )
  return rows.length > 0
}

export class ReplyLimitReachedError extends Error {}

export async function insertAnnotationReply(
  input: {
    organizationId: string
    annotationId: string
    authorKind: AnnotationAuthor
    body: string
    createdBy: string
    addressesAgent?: boolean
    mentions?: MarkMention[]
  },
  afterInsert?: InTransaction<DocumentAnnotationReplyRow>
): Promise<DocumentAnnotationReplyRow> {
  const db = getDb()
  return withTenant({ organizationId: input.organizationId }, () =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`document_annotation_replies:${input.annotationId}`}, 0))`
      )
      const [current] = await tx
        .select({ count: sql<number | string>`count(*)` })
        .from(documentAnnotationReplies)
        .where(
          and(
            eq(documentAnnotationReplies.organizationId, input.organizationId),
            eq(documentAnnotationReplies.annotationId, input.annotationId)
          )
        )
      if (Number(current?.count ?? 0) >= MAX_REPLIES_PER_ANNOTATION) throw new ReplyLimitReachedError()
      const [reply] = await tx.insert(documentAnnotationReplies).values(input).returning()
      await tx
        .update(documentAnnotations)
        .set({ updatedAt: new Date() })
        .where(
          and(
            eq(documentAnnotations.organizationId, input.organizationId),
            eq(documentAnnotations.id, input.annotationId)
          )
        )
      if (afterInsert) await afterInsert(tx, reply)
      return reply
    })
  )
}

export async function deleteAnnotationReply(
  organizationId: string,
  annotationId: string,
  replyId: string,
  expectedBody?: string
): Promise<boolean> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .delete(documentAnnotationReplies)
      .where(
        and(
          eq(documentAnnotationReplies.organizationId, organizationId),
          eq(documentAnnotationReplies.annotationId, annotationId),
          eq(documentAnnotationReplies.id, replyId),
          ...(expectedBody === undefined ? [] : [eq(documentAnnotationReplies.body, expectedBody)])
        )
      )
      .returning({ id: documentAnnotationReplies.id })
  )
  return rows.length > 0
}

export async function updateAnnotationReply(
  organizationId: string,
  annotationId: string,
  replyId: string,
  expectedBody: string,
  changes: { body: string; mentions: MarkMention[] }
): Promise<DocumentAnnotationReplyRow | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .update(documentAnnotationReplies)
      .set({ body: changes.body, mentions: changes.mentions, editedAt: sql`now()` })
      .where(
        and(
          eq(documentAnnotationReplies.organizationId, organizationId),
          eq(documentAnnotationReplies.annotationId, annotationId),
          eq(documentAnnotationReplies.id, replyId),
          eq(documentAnnotationReplies.body, expectedBody)
        )
      )
      .returning()
  )
  return row ?? null
}
