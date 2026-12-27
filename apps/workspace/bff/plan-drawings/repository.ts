import 'server-only'
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { documents } from '@/lib/db/schema/documents'
import { planDrawings, type NewPlanDrawingRow, type PlanDrawingRow } from '@/lib/db/schema/plan-drawings'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type { OffsetPage } from '@/lib/api/offset-page'
import type { StoredElement } from './wire'

export interface DrawnOn {
  organizationId: string
  documentId: string
  versionId: string
}

const onVersion = (at: DrawnOn) =>
  and(eq(planDrawings.organizationId, at.organizationId), eq(planDrawings.documentId, at.documentId), eq(planDrawings.versionId, at.versionId))

/** One row more than asked for, so the caller can tell whether another page follows. */
export async function listDrawings(at: DrawnOn, reader: DocumentReader, window: OffsetPage, page?: number): Promise<PlanDrawingRow[]> {
  const rows = await withTenant({ organizationId: at.organizationId }, () =>
    getDb()
      .select({ row: planDrawings })
      .from(planDrawings)
      .innerJoin(documents, eq(documents.id, planDrawings.documentId))
      .where(and(onVersion(at), page === undefined ? undefined : eq(planDrawings.page, page), documentVisibleTo(reader)))
      .orderBy(asc(planDrawings.page), asc(planDrawings.createdAt), asc(planDrawings.id))
      .limit(window.limit + 1)
      .offset(window.offset)
  )
  return rows.map(({ row }) => row)
}

export interface VersionDrawings {
  documentId: string
  filename: string
  versionId: string
  number: number
  code: string | null
  drawings: number
  people: string[]
  byAgent: boolean
}

export function versionsWithDrawings(organizationId: string, documentIds: readonly string[], reader: DocumentReader): Promise<VersionDrawings[]> {
  return withTenant({ organizationId }, () =>
    getDb()
      .select({
        documentId: documents.id,
        filename: documents.filename,
        versionId: documentVersions.id,
        number: documentVersions.versionNumber,
        code: documentVersions.titleBlockCode,
        drawings: count(planDrawings.id),
        people: sql<string[]>`coalesce(array_agg(DISTINCT ${planDrawings.createdBy}) FILTER (WHERE ${planDrawings.authorKind} = 'person'), '{}')`,
        byAgent: sql<boolean>`bool_or(${planDrawings.authorKind} = 'agent')`,
      })
      .from(planDrawings)
      .innerJoin(documentVersions, eq(documentVersions.id, planDrawings.versionId))
      .innerJoin(documents, eq(documents.id, planDrawings.documentId))
      .where(and(eq(planDrawings.organizationId, organizationId), inArray(planDrawings.documentId, [...documentIds]), documentVisibleTo(reader)))
      .groupBy(documents.id, documents.filename, documentVersions.id, documentVersions.versionNumber, documentVersions.titleBlockCode)
      .orderBy(desc(documentVersions.versionNumber))
  )
}

export async function insertDrawing(values: NewPlanDrawingRow): Promise<PlanDrawingRow> {
  const [row] = await withTenant({ organizationId: values.organizationId }, () => getDb().insert(planDrawings).values(values).returning())
  return row
}

export interface OwnScene {
  page: number
  userId: string
  elements: StoredElement[]
  replaces: readonly { id: string; revision: number }[]
}

/** Puts one scene in the place of a person's own drawings on a page; `conflict` when they are not the ones that person read. */
export async function replaceOwnDrawings(at: DrawnOn, scene: OwnScene): Promise<PlanDrawingRow | null | 'conflict'> {
  return withTenant({ organizationId: at.organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`plan-drawing:${at.versionId}:${scene.page}:${scene.userId}`}, 0))`)
      const own = and(onVersion(at), eq(planDrawings.page, scene.page), eq(planDrawings.createdBy, scene.userId), eq(planDrawings.authorKind, 'person'))
      const standing = await tx.select({ id: planDrawings.id, revision: planDrawings.revision }).from(planDrawings).where(own).orderBy(asc(planDrawings.createdAt), asc(planDrawings.id))
      const read = new Map(scene.replaces.map(({ id, revision }) => [id, revision]))
      if (standing.length !== read.size || standing.some(({ id, revision }) => read.get(id) !== revision)) return 'conflict'
      const [kept, ...merged] = standing
      const gone = scene.elements.length === 0 ? standing : merged
      if (gone.length > 0) await tx.delete(planDrawings).where(and(own, inArray(planDrawings.id, gone.map(({ id }) => id))))
      if (scene.elements.length === 0) return null
      if (kept) {
        const [row] = await tx
          .update(planDrawings)
          .set({ form: 'scene', elements: scene.elements, title: null, revision: kept.revision + 1, updatedAt: new Date() })
          .where(and(own, eq(planDrawings.id, kept.id)))
          .returning()
        return row
      }
      const [row] = await tx
        .insert(planDrawings)
        .values({ ...at, page: scene.page, form: 'scene', elements: scene.elements, authorKind: 'person', createdBy: scene.userId })
        .returning()
      return row
    })
  )
}

/** Copies every drawing of one version onto another; one copied before stays as it is. */
export async function copyDrawings(from: DrawnOn, to: DrawnOn, author: Pick<NewPlanDrawingRow, 'authorKind' | 'createdBy'>): Promise<number> {
  return withTenant({ organizationId: to.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const rows = await tx.select().from(planDrawings).where(onVersion(from)).orderBy(asc(planDrawings.createdAt), asc(planDrawings.id))
      if (rows.length === 0) return 0
      const copied = await tx
        .insert(planDrawings)
        .values(rows.map(({ id, page, form, elements, title }) => ({ ...to, ...author, page, form, elements, title, copiedFromId: id })))
        .onConflictDoNothing()
        .returning({ id: planDrawings.id })
      return copied.length
    })
  )
}

export async function findDrawing(organizationId: string, documentId: string, drawingId: string): Promise<PlanDrawingRow | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(planDrawings)
      .where(and(eq(planDrawings.organizationId, organizationId), eq(planDrawings.documentId, documentId), eq(planDrawings.id, drawingId)))
      .limit(1)
  )
  return row ?? null
}

export async function deleteDrawing(row: PlanDrawingRow): Promise<void> {
  await withTenant({ organizationId: row.organizationId }, () =>
    getDb().delete(planDrawings).where(and(eq(planDrawings.organizationId, row.organizationId), eq(planDrawings.id, row.id)))
  )
}
