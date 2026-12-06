import 'server-only'
import { and, asc, count, desc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import {
  planCheckDocuments,
  planCheckFindings,
  planCheckNotRaised,
  planCheckPoints,
  planChecks,
  type PlanCheckRow,
} from '@/lib/db/schema/plan-checks'
import { withTenant } from '@/lib/db/tenant-context'
import { outsideHiddenFolders } from '@/lib/documents/repository'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type { AnnotationKind, AnnotationStatus } from '@/lib/annotations/types'
import type { FindingState } from '@/lib/annotations/finding'
import type { SetAsideReason } from '@/lib/annotations/set-aside-wire'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { PlanCheckFocus, PlanCheckRole, PlanCheckStarter, PlanCheckStatus, PointOutcome } from './wire'

export interface CheckDocumentRow {
  documentId: string
  versionId: string
  role: PlanCheckRole
  pages: number[] | null
  note: string | null
}

export interface NewPlanCheck {
  organizationId: string
  projectId: string
  title: string
  purpose: string | null
  focus: PlanCheckFocus[] | null
  startedBy: string
  startedByKind: PlanCheckStarter
  conversationId: string | null
  documents: CheckDocumentRow[]
  points: string[]
}

export interface DocumentReadScope {
  reader: DocumentReader
  hiddenFolderIds: readonly string[]
}

const documentsRows = (check: { id: string; organizationId: string; projectId: string }, rows: CheckDocumentRow[]) =>
  rows.map((row, index) => ({
    checkId: check.id,
    organizationId: check.organizationId,
    projectId: check.projectId,
    documentId: row.documentId,
    versionId: row.versionId,
    position: index + 1,
    role: row.role,
    pages: row.pages,
    note: row.note,
  }))

const pointRows = (check: { id: string; organizationId: string }, texts: string[], from = 1) =>
  texts.map((text, index) => ({ checkId: check.id, organizationId: check.organizationId, position: from + index, text }))

export async function insertPlanCheck(input: NewPlanCheck): Promise<PlanCheckRow> {
  const db = getDb()
  return withTenant({ organizationId: input.organizationId }, () =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(planChecks)
        .values({
          organizationId: input.organizationId,
          projectId: input.projectId,
          title: input.title,
          purpose: input.purpose,
          focus: input.focus,
          startedBy: input.startedBy,
          startedByKind: input.startedByKind,
          conversationId: input.conversationId,
        })
        .returning()
      await tx.insert(planCheckDocuments).values(documentsRows(row, input.documents))
      if (input.points.length > 0) await tx.insert(planCheckPoints).values(pointRows(row, input.points))
      return row
    })
  )
}

export async function findPlanCheck(organizationId: string, projectId: string, checkId: string): Promise<PlanCheckRow | null> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select()
      .from(planChecks)
      .where(and(eq(planChecks.organizationId, organizationId), eq(planChecks.projectId, projectId), eq(planChecks.id, checkId)))
      .limit(1)
  )
  return rows[0] ?? null
}

export async function findPlanCheckById(checkId: string): Promise<PlanCheckRow | null> {
  const db = getDb()
  const rows = await db.select().from(planChecks).where(eq(planChecks.id, checkId)).limit(1)
  return rows[0] ?? null
}

export interface CheckDocumentRecord {
  documentId: string
  filename: string
  displayName: string | null
  versionId: string
  versionNumber: number | null
  publishedVersionId: string | null
  role: PlanCheckRole
  pages: number[] | null
  note: string | null
}

export async function listCheckDocuments(
  organizationId: string,
  checkId: string,
  scope: DocumentReadScope
): Promise<CheckDocumentRecord[]> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        documentId: planCheckDocuments.documentId,
        filename: documents.filename,
        displayName: documents.displayName,
        versionId: planCheckDocuments.versionId,
        versionNumber: documentVersions.versionNumber,
        publishedVersionId: documents.publishedVersionId,
        role: planCheckDocuments.role,
        pages: planCheckDocuments.pages,
        note: planCheckDocuments.note,
      })
      .from(planCheckDocuments)
      .innerJoin(documents, eq(documents.id, planCheckDocuments.documentId))
      .leftJoin(documentVersions, eq(documentVersions.id, planCheckDocuments.versionId))
      .where(
        and(
          eq(planCheckDocuments.organizationId, organizationId),
          eq(planCheckDocuments.checkId, checkId),
          eq(documents.lifecycle, 'active'),
          documentVisibleTo(scope.reader),
          ...outsideHiddenFolders(scope.hiddenFolderIds)
        )
      )
      .orderBy(asc(planCheckDocuments.position))
  )
  return rows.map((row) => ({ ...row, versionNumber: row.versionNumber === null ? null : Number(row.versionNumber) }))
}

export interface CheckPointRecord {
  id: string
  position: number
  text: string
  outcome: PointOutcome
  reason: string | null
}

export async function listCheckPoints(organizationId: string, checkId: string): Promise<CheckPointRecord[]> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select({
        id: planCheckPoints.id,
        position: planCheckPoints.position,
        text: planCheckPoints.text,
        outcome: planCheckPoints.outcome,
        reason: planCheckPoints.reason,
      })
      .from(planCheckPoints)
      .where(and(eq(planCheckPoints.organizationId, organizationId), eq(planCheckPoints.checkId, checkId)))
      .orderBy(asc(planCheckPoints.position))
  )
}

export interface FindingRecord {
  annotationId: string
  documentId: string
  number: number
  page: number
  x: number
  y: number
  w: number | null
  h: number | null
  points: PagePoint[] | null
  kind: AnnotationKind
  finding: FindingState | null
  status: AnnotationStatus
  body: string
  setAsideReason: SetAsideReason | null
  setAsideNote: string | null
}

export async function listCheckFindings(
  organizationId: string,
  checkId: string,
  scope: DocumentReadScope
): Promise<FindingRecord[]> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        annotationId: documentAnnotations.id,
        documentId: documentAnnotations.documentId,
        number: documentAnnotations.number,
        page: documentAnnotations.page,
        x: documentAnnotations.x,
        y: documentAnnotations.y,
        w: documentAnnotations.w,
        h: documentAnnotations.h,
        points: documentAnnotations.points,
        kind: documentAnnotations.kind,
        finding: documentAnnotations.finding,
        status: documentAnnotations.status,
        body: documentAnnotations.body,
        setAsideReason: documentAnnotations.setAsideReason,
        setAsideNote: documentAnnotations.setAsideNote,
      })
      .from(planCheckFindings)
      .innerJoin(documentAnnotations, eq(documentAnnotations.id, planCheckFindings.annotationId))
      .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
      .where(
        and(
          eq(planCheckFindings.organizationId, organizationId),
          eq(planCheckFindings.checkId, checkId),
          documentVisibleTo(scope.reader),
          ...outsideHiddenFolders(scope.hiddenFolderIds)
        )
      )
      .orderBy(asc(documentAnnotations.documentId), asc(documentAnnotations.page), asc(documentAnnotations.number))
  )
  return rows.map((row) => ({ ...row, number: Number(row.number), page: Number(row.page), x: Number(row.x), y: Number(row.y) }))
}

export interface NotRaisedRecord {
  annotationId: string
  documentId: string
  number: number
  page: number
  body: string
  reason: SetAsideReason
  note: string | null
  closedBy: string | null
  closedAt: Date | null
}

/** The findings set aside earlier that this check met and did not raise again, while they stay set aside. */
export async function listCheckNotRaised(
  organizationId: string,
  checkId: string,
  scope: DocumentReadScope
): Promise<NotRaisedRecord[]> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({
        annotationId: documentAnnotations.id,
        documentId: documentAnnotations.documentId,
        number: documentAnnotations.number,
        page: documentAnnotations.page,
        body: documentAnnotations.body,
        reason: documentAnnotations.setAsideReason,
        note: documentAnnotations.setAsideNote,
        closedBy: documentAnnotations.closedBy,
        closedAt: documentAnnotations.closedAt,
      })
      .from(planCheckNotRaised)
      .innerJoin(documentAnnotations, eq(documentAnnotations.id, planCheckNotRaised.annotationId))
      .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
      .where(
        and(
          eq(planCheckNotRaised.organizationId, organizationId),
          eq(planCheckNotRaised.checkId, checkId),
          isNotNull(documentAnnotations.setAsideReason),
          documentVisibleTo(scope.reader),
          ...outsideHiddenFolders(scope.hiddenFolderIds)
        )
      )
      .orderBy(asc(documentAnnotations.documentId), asc(documentAnnotations.page), asc(documentAnnotations.number))
  )
  return rows.flatMap((row) =>
    row.reason
      ? [{ ...row, reason: row.reason, number: Number(row.number), page: Number(row.page), closedAt: row.closedAt ? new Date(row.closedAt) : null }]
      : []
  )
}

/** Notes on every running check that has this file that it met these set-aside findings and did not raise them. */
export async function noteNotRaisedOnRunningChecks(
  organizationId: string,
  documentId: string,
  annotationIds: readonly string[]
): Promise<void> {
  if (annotationIds.length === 0) return
  const db = getDb()
  await withTenant({ organizationId }, async () => {
    const running = await db
      .select({ checkId: planChecks.id })
      .from(planChecks)
      .innerJoin(planCheckDocuments, eq(planCheckDocuments.checkId, planChecks.id))
      .where(
        and(
          eq(planChecks.organizationId, organizationId),
          eq(planChecks.status, 'running'),
          eq(planCheckDocuments.documentId, documentId)
        )
      )
    if (running.length === 0) return
    await db
      .insert(planCheckNotRaised)
      .values(running.flatMap(({ checkId }) => annotationIds.map((annotationId) => ({ checkId, organizationId, annotationId }))))
      .onConflictDoNothing()
  })
}

export interface PlanCheckListRow {
  check: PlanCheckRow
  pointsDone: number
  pointsTotal: number
  findings: number
}

const pointsDone = sql<number>`(SELECT count(*) FROM ${planCheckPoints} p WHERE p.check_id = ${planChecks.id} AND p.outcome <> 'planned')`
const pointsTotal = sql<number>`(SELECT count(*) FROM ${planCheckPoints} p WHERE p.check_id = ${planChecks.id})`
const findingsCount = sql<number>`(SELECT count(*) FROM ${planCheckFindings} f WHERE f.check_id = ${planChecks.id})`

export async function listPlanChecks(
  organizationId: string,
  projectId: string,
  query: { status?: PlanCheckStatus; documentId?: string; limit: number; before?: { createdAt: string; id: string } | null }
): Promise<PlanCheckListRow[]> {
  const db = getDb()
  const where: SQL[] = [eq(planChecks.organizationId, organizationId), eq(planChecks.projectId, projectId)]
  if (query.status) where.push(eq(planChecks.status, query.status))
  if (query.documentId) {
    where.push(
      sql`EXISTS (SELECT 1 FROM ${planCheckDocuments} d WHERE d.check_id = ${planChecks.id} AND d.document_id = ${query.documentId})`
    )
  }
  if (query.before) {
    where.push(sql`(${planChecks.createdAt}, ${planChecks.id}) < (${query.before.createdAt}::timestamptz, ${query.before.id}::uuid)`)
  }
  const rows = await withTenant({ organizationId }, () =>
    db
      .select({ check: planChecks, pointsDone, pointsTotal, findings: findingsCount })
      .from(planChecks)
      .where(and(...where))
      .orderBy(desc(planChecks.createdAt), desc(planChecks.id))
      .limit(query.limit)
  )
  return rows.map((row) => ({
    check: row.check,
    pointsDone: Number(row.pointsDone),
    pointsTotal: Number(row.pointsTotal),
    findings: Number(row.findings),
  }))
}

export interface PlanPatch {
  title?: string
  purpose?: string | null
  focus?: PlanCheckFocus[] | null
  documents?: CheckDocumentRow[]
  points?: string[]
}

export async function updatePlannedCheck(
  organizationId: string,
  projectId: string,
  checkId: string,
  patch: PlanPatch
): Promise<PlanCheckRow | null> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const set = {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.purpose !== undefined ? { purpose: patch.purpose } : {}),
        ...(patch.focus !== undefined ? { focus: patch.focus } : {}),
      }
      const [row] = await tx
        .update(planChecks)
        .set(Object.keys(set).length > 0 ? set : { status: 'planned' })
        .where(
          and(
            eq(planChecks.organizationId, organizationId),
            eq(planChecks.projectId, projectId),
            eq(planChecks.id, checkId),
            eq(planChecks.status, 'planned')
          )
        )
        .returning()
      if (!row) return null
      if (patch.documents) {
        await tx.delete(planCheckDocuments).where(eq(planCheckDocuments.checkId, checkId))
        await tx.insert(planCheckDocuments).values(documentsRows(row, patch.documents))
      }
      if (patch.points) {
        await tx.delete(planCheckPoints).where(eq(planCheckPoints.checkId, checkId))
        if (patch.points.length > 0) await tx.insert(planCheckPoints).values(pointRows(row, patch.points))
      }
      return row
    })
  )
}

export type CheckMove =
  | { to: 'running'; confirmedBy: string; conversationId: string }
  | { to: 'done'; summary: string | null }
  | { to: 'cancelled'; summary: string | null }
  | { to: 'planned' }

export async function moveCheck(
  organizationId: string,
  checkId: string,
  from: readonly PlanCheckStatus[],
  move: CheckMove
): Promise<PlanCheckRow | null> {
  const db = getDb()
  const set =
    move.to === 'running'
      ? { status: move.to, confirmedBy: move.confirmedBy, conversationId: move.conversationId, startedAt: sql`now()` }
      : move.to === 'planned'
        ? { status: move.to, confirmedBy: null, startedAt: null }
        : { status: move.to, summary: move.summary, finishedAt: sql`now()` }
  const rows = await withTenant({ organizationId }, () =>
    db
      .update(planChecks)
      .set(set)
      .where(and(eq(planChecks.organizationId, organizationId), eq(planChecks.id, checkId), inArray(planChecks.status, [...from])))
      .returning()
  )
  return rows[0] ?? null
}

export interface PointOutcomeWrite {
  pointId: string
  outcome: Exclude<PointOutcome, 'planned'>
  reason: string | null
}

export async function recordPointOutcomes(
  organizationId: string,
  checkId: string,
  writes: PointOutcomeWrite[],
  added: string[]
): Promise<{ running: boolean; unknown: string[] }> {
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const [check] = await tx
        .select({ id: planChecks.id, organizationId: planChecks.organizationId })
        .from(planChecks)
        .where(and(eq(planChecks.organizationId, organizationId), eq(planChecks.id, checkId), eq(planChecks.status, 'running')))
        .for('update')
      if (!check) return { running: false, unknown: [] }
      const unknown: string[] = []
      for (const write of writes) {
        const updated = await tx
          .update(planCheckPoints)
          .set({ outcome: write.outcome, reason: write.reason })
          .where(and(eq(planCheckPoints.checkId, checkId), eq(planCheckPoints.id, write.pointId)))
          .returning({ id: planCheckPoints.id })
        if (updated.length === 0) unknown.push(write.pointId)
      }
      if (added.length > 0) {
        const [last] = await tx
          .select({ n: sql<number>`coalesce(max(${planCheckPoints.position}), 0)` })
          .from(planCheckPoints)
          .where(eq(planCheckPoints.checkId, checkId))
        await tx.insert(planCheckPoints).values(pointRows(check, added, Number(last?.n ?? 0) + 1))
      }
      return { running: true, unknown }
    })
  )
}

export async function closeOpenPoints(organizationId: string, checkId: string, reason: string): Promise<number> {
  const db = getDb()
  const rows = await withTenant({ organizationId }, () =>
    db
      .update(planCheckPoints)
      .set({ outcome: 'not_checked', reason })
      .where(
        and(
          eq(planCheckPoints.organizationId, organizationId),
          eq(planCheckPoints.checkId, checkId),
          eq(planCheckPoints.outcome, 'planned')
        )
      )
      .returning({ id: planCheckPoints.id })
  )
  return rows.length
}

export interface AnnotationPlace {
  id: string
  documentId: string
}

export async function findProjectAnnotations(
  organizationId: string,
  projectId: string,
  ids: readonly string[],
  scope: DocumentReadScope
): Promise<AnnotationPlace[]> {
  if (ids.length === 0) return []
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db
      .select({ id: documentAnnotations.id, documentId: documentAnnotations.documentId })
      .from(documentAnnotations)
      .innerJoin(documents, eq(documents.id, documentAnnotations.documentId))
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          inArray(documentAnnotations.id, [...ids]),
          eq(documents.projectId, projectId),
          documentVisibleTo(scope.reader),
          ...outsideHiddenFolders(scope.hiddenFolderIds)
        )
      )
  )
}

export async function insertFindings(
  organizationId: string,
  checkId: string,
  annotationIds: readonly string[]
): Promise<{ linked: string[]; elsewhere: string[] }> {
  if (annotationIds.length === 0) return { linked: [], elsewhere: [] }
  const db = getDb()
  return withTenant({ organizationId }, () =>
    db.transaction(async (tx) => {
      const linked = await tx
        .insert(planCheckFindings)
        .values(annotationIds.map((annotationId) => ({ checkId, organizationId, annotationId })))
        .onConflictDoNothing()
        .returning({ annotationId: planCheckFindings.annotationId })
      const owners = await tx
        .select({ annotationId: planCheckFindings.annotationId, checkId: planCheckFindings.checkId })
        .from(planCheckFindings)
        .where(inArray(planCheckFindings.annotationId, [...annotationIds]))
      return {
        linked: linked.map((row) => row.annotationId),
        elsewhere: owners.filter((row) => row.checkId !== checkId).map((row) => row.annotationId),
      }
    })
  )
}

export async function countFindings(organizationId: string, checkId: string): Promise<number> {
  const db = getDb()
  const [row] = await withTenant({ organizationId }, () =>
    db
      .select({ n: count() })
      .from(planCheckFindings)
      .where(and(eq(planCheckFindings.organizationId, organizationId), eq(planCheckFindings.checkId, checkId)))
  )
  return Number(row?.n ?? 0)
}

export async function setCheckConversation(organizationId: string, checkId: string, conversationId: string): Promise<void> {
  const db = getDb()
  await withTenant({ organizationId }, () =>
    db
      .update(planChecks)
      .set({ conversationId })
      .where(and(eq(planChecks.organizationId, organizationId), eq(planChecks.id, checkId)))
  )
}
