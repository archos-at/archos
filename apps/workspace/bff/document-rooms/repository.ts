import 'server-only'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import {
  documentRoomCorrections,
  documentRoomPages,
  documentRooms,
  type DocumentRoomCorrectionRow,
  type DocumentRoomPageRow,
  type DocumentRoomRow,
  type NewDocumentRoomRow,
} from '@/lib/db/schema/document-rooms'
import { withTenant } from '@/lib/db/tenant-context'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type {
  RoomPageState,
  RoomPremise,
  RoomReadTrigger,
  RoomScale,
  StoredMeasurement,
  StoredNoNumber,
} from './wire'

export const READING_TAKEN_OVER_MS = 3 * 60_000

type Place = [number, number]

export interface RoomVersion {
  organizationId: string
  documentId: string
  versionId: string
}

export interface StoredRoom {
  room: DocumentRoomRow
  correction: DocumentRoomCorrectionRow | null
}

const visible = (version: RoomVersion, reader: DocumentReader) =>
  and(eq(documents.organizationId, version.organizationId), eq(documents.id, version.documentId), documentVisibleTo(reader))

export async function listRoomPages(
  version: RoomVersion,
  reader: DocumentReader,
  page?: number
): Promise<DocumentRoomPageRow[]> {
  const db = getDb()
  const rows = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .select({ row: documentRoomPages })
      .from(documentRoomPages)
      .innerJoin(documents, eq(documents.id, documentRoomPages.documentId))
      .where(
        and(
          eq(documentRoomPages.organizationId, version.organizationId),
          eq(documentRoomPages.documentId, version.documentId),
          eq(documentRoomPages.versionId, version.versionId),
          ...(page === undefined ? [] : [eq(documentRoomPages.page, page)]),
          visible(version, reader)
        )
      )
      .orderBy(asc(documentRoomPages.page))
  )
  return rows.map(({ row }) => row)
}

export async function listRoomsOfPages(
  version: RoomVersion,
  pages: readonly DocumentRoomPageRow[],
  reader: DocumentReader
): Promise<StoredRoom[]> {
  if (pages.length === 0) return []
  const db = getDb()
  const rooms = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .select({ room: documentRooms })
      .from(documentRooms)
      .innerJoin(documentRoomPages, eq(documentRoomPages.id, documentRooms.pageId))
      .innerJoin(documents, eq(documents.id, documentRooms.documentId))
      .where(
        and(
          eq(documentRooms.organizationId, version.organizationId),
          eq(documentRooms.documentId, version.documentId),
          inArray(
            documentRooms.pageId,
            pages.map((page) => page.id)
          ),
          eq(documentRooms.generation, documentRoomPages.generation),
          visible(version, reader)
        )
      )
      .orderBy(asc(documentRooms.page), asc(documentRooms.position))
  )
  const corrections = await activeCorrections(
    version,
    rooms.map(({ room }) => room.id),
    reader
  )
  return rooms.map(({ room }) => ({ room, correction: corrections.get(room.id) ?? null }))
}

async function activeCorrections(
  version: RoomVersion,
  roomIds: readonly string[],
  reader: DocumentReader
): Promise<Map<string, DocumentRoomCorrectionRow>> {
  if (roomIds.length === 0) return new Map()
  const db = getDb()
  const rows = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .selectDistinctOn([documentRoomCorrections.roomId], { row: documentRoomCorrections })
      .from(documentRoomCorrections)
      .innerJoin(documents, eq(documents.id, documentRoomCorrections.documentId))
      .where(
        and(
          eq(documentRoomCorrections.organizationId, version.organizationId),
          inArray(documentRoomCorrections.roomId, [...roomIds]),
          isNull(documentRoomCorrections.revertedAt),
          visible(version, reader)
        )
      )
      .orderBy(documentRoomCorrections.roomId, desc(documentRoomCorrections.createdAt), desc(documentRoomCorrections.id))
  )
  return new Map(rows.map(({ row }) => [row.roomId, row]))
}

export async function findStoredRoom(
  version: RoomVersion,
  roomId: string,
  reader: DocumentReader
): Promise<(StoredRoom & { page: DocumentRoomPageRow }) | null> {
  const db = getDb()
  const [found] = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .select({ room: documentRooms, page: documentRoomPages })
      .from(documentRooms)
      .innerJoin(documentRoomPages, eq(documentRoomPages.id, documentRooms.pageId))
      .innerJoin(documents, eq(documents.id, documentRooms.documentId))
      .where(
        and(
          eq(documentRooms.organizationId, version.organizationId),
          eq(documentRooms.documentId, version.documentId),
          eq(documentRooms.versionId, version.versionId),
          eq(documentRooms.id, roomId),
          eq(documentRooms.generation, documentRoomPages.generation),
          visible(version, reader)
        )
      )
      .limit(1)
  )
  if (!found) return null
  const corrections = await activeCorrections(version, [found.room.id], reader)
  return { room: found.room, page: found.page, correction: corrections.get(found.room.id) ?? null }
}

export interface PageClaim {
  page: number
  calibrations: string
  trigger: RoomReadTrigger
}

export type Claimed = { claimed: true; row: DocumentRoomPageRow } | { claimed: false; row: DocumentRoomPageRow }

function readAgain(row: DocumentRoomPageRow, claim: PageClaim, now: number): boolean {
  if (row.state === 'reading') return now - row.startedAt.getTime() > READING_TAKEN_OVER_MS
  return row.state === 'failed' || row.calibrations !== claim.calibrations
}

export async function claimRoomPage(
  version: RoomVersion,
  claim: PageClaim,
  reader: DocumentReader,
  now = Date.now()
): Promise<Claimed> {
  const db = getDb()
  return withTenant({ organizationId: version.organizationId }, () =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`document_room_pages:${version.organizationId}:${version.versionId}:${claim.page}`}, 0))`
      )
      const [current] = await tx
        .select({ row: documentRoomPages })
        .from(documentRoomPages)
        .innerJoin(documents, eq(documents.id, documentRoomPages.documentId))
        .where(
          and(
            eq(documentRoomPages.organizationId, version.organizationId),
            eq(documentRoomPages.versionId, version.versionId),
            eq(documentRoomPages.page, claim.page),
            visible(version, reader)
          )
        )
        .limit(1)
      if (current && !readAgain(current.row, claim, now)) return { claimed: false, row: current.row }
      const reading = {
        state: 'reading' as const,
        calibrations: claim.calibrations,
        trigger: claim.trigger,
        startedAt: new Date(now),
        readAt: null,
        reason: null,
      }
      const [row] = current
        ? await tx
            .update(documentRoomPages)
            .set({ ...reading, generation: current.row.generation + 1 })
            .where(and(eq(documentRoomPages.organizationId, version.organizationId), eq(documentRoomPages.id, current.row.id)))
            .returning()
        : await tx
            .insert(documentRoomPages)
            .values({ ...version, page: claim.page, generation: 1, ...reading })
            .returning()
      return { claimed: true, row }
    })
  )
}

export interface PageOutcome {
  state: Exclude<RoomPageState, 'reading'>
  scales: RoomScale[]
  modelRead: boolean
  capped: boolean
  reason: string | null
}

export type NewRoom = Omit<
  NewDocumentRoomRow,
  | 'id'
  | 'organizationId'
  | 'documentId'
  | 'versionId'
  | 'pageId'
  | 'page'
  | 'generation'
  | 'position'
  | 'createdAt'
  | 'revision'
>

export async function finishRoomPage(
  version: RoomVersion,
  claimed: DocumentRoomPageRow,
  outcome: PageOutcome,
  rooms: readonly NewRoom[]
): Promise<{ page: DocumentRoomPageRow; rooms: DocumentRoomRow[] } | null> {
  const db = getDb()
  return withTenant({ organizationId: version.organizationId }, () =>
    db.transaction(async (tx) => {
      const [page] = await tx
        .update(documentRoomPages)
        .set({ ...outcome, readAt: sql`now()` })
        .where(
          and(
            eq(documentRoomPages.organizationId, version.organizationId),
            eq(documentRoomPages.id, claimed.id),
            eq(documentRoomPages.generation, claimed.generation),
            eq(documentRoomPages.state, 'reading')
          )
        )
        .returning()
      if (!page) return null
      const written =
        rooms.length === 0
          ? []
          : await tx
              .insert(documentRooms)
              .values(
                rooms.map((room, position) => ({
                  ...room,
                  ...version,
                  pageId: page.id,
                  page: page.page,
                  generation: page.generation,
                  position,
                }))
              )
              .returning()
      return { page, rooms: written }
    })
  )
}

export async function correctionsToCarry(
  version: RoomVersion,
  page: DocumentRoomPageRow,
  reader: DocumentReader
): Promise<DocumentRoomCorrectionRow[]> {
  if (page.generation <= 1) return []
  const db = getDb()
  const rows = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .selectDistinctOn([documentRoomCorrections.roomId], { row: documentRoomCorrections })
      .from(documentRoomCorrections)
      .innerJoin(documentRooms, eq(documentRooms.id, documentRoomCorrections.roomId))
      .innerJoin(documents, eq(documents.id, documentRoomCorrections.documentId))
      .where(
        and(
          eq(documentRoomCorrections.organizationId, version.organizationId),
          eq(documentRooms.pageId, page.id),
          eq(documentRooms.generation, page.generation - 1),
          isNull(documentRoomCorrections.revertedAt),
          visible(version, reader)
        )
      )
      .orderBy(documentRoomCorrections.roomId, desc(documentRoomCorrections.createdAt), desc(documentRoomCorrections.id))
  )
  return rows.map(({ row }) => row)
}

export interface NewCorrection {
  roomId: string
  outline: Place[]
  measurement: StoredMeasurement | null
  noNumber: StoredNoNumber | null
  premise: RoomPremise
  createdBy: string
  carriedFrom?: string
}

export type Corrected = { room: DocumentRoomRow; correction: DocumentRoomCorrectionRow } | 'conflict'

export async function correctRoom(
  version: RoomVersion,
  correction: NewCorrection,
  expectedRevision: number | null
): Promise<Corrected> {
  const db = getDb()
  return withTenant({ organizationId: version.organizationId }, () =>
    db.transaction(async (tx) => {
      const [room] = await tx
        .update(documentRooms)
        .set({ revision: sql`${documentRooms.revision} + 1` })
        .where(
          and(
            eq(documentRooms.organizationId, version.organizationId),
            eq(documentRooms.documentId, version.documentId),
            eq(documentRooms.id, correction.roomId),
            ...(expectedRevision === null ? [] : [eq(documentRooms.revision, expectedRevision)])
          )
        )
        .returning()
      if (!room) return 'conflict'
      const [row] = await tx
        .insert(documentRoomCorrections)
        .values({
          ...version,
          roomId: room.id,
          outline: correction.outline,
          measurement: correction.measurement,
          noNumber: correction.noNumber,
          premise: correction.premise,
          createdBy: correction.createdBy,
          carriedFrom: correction.carriedFrom ?? null,
          carryOutcome: correction.carriedFrom ? 'applied' : null,
        })
        .returning()
      return { room, correction: row }
    })
  )
}

export type Reverted = DocumentRoomRow | 'conflict' | 'not-latest'

export async function revertRoomCorrection(
  version: RoomVersion,
  target: { roomId: string; correctionId: string; expectedRevision: number | null; revertedBy: string },
  reader: DocumentReader
): Promise<Reverted> {
  const db = getDb()
  return withTenant({ organizationId: version.organizationId }, () =>
    db.transaction(async (tx): Promise<Reverted> => {
      const [latest] = await tx
        .select({ id: documentRoomCorrections.id })
        .from(documentRoomCorrections)
        .innerJoin(documents, eq(documents.id, documentRoomCorrections.documentId))
        .where(
          and(
            eq(documentRoomCorrections.organizationId, version.organizationId),
            eq(documentRoomCorrections.roomId, target.roomId),
            isNull(documentRoomCorrections.revertedAt),
            visible(version, reader)
          )
        )
        .orderBy(desc(documentRoomCorrections.createdAt), desc(documentRoomCorrections.id))
        .limit(1)
        .for('update', { of: documentRoomCorrections })
      if (latest?.id !== target.correctionId) return 'not-latest'
      const [room] = await tx
        .update(documentRooms)
        .set({ revision: sql`${documentRooms.revision} + 1` })
        .where(
          and(
            eq(documentRooms.organizationId, version.organizationId),
            eq(documentRooms.documentId, version.documentId),
            eq(documentRooms.id, target.roomId),
            ...(target.expectedRevision === null ? [] : [eq(documentRooms.revision, target.expectedRevision)])
          )
        )
        .returning()
      if (!room) return 'conflict'
      await tx
        .update(documentRoomCorrections)
        .set({ revertedAt: sql`now()`, revertedBy: target.revertedBy })
        .where(
          and(
            eq(documentRoomCorrections.organizationId, version.organizationId),
            eq(documentRoomCorrections.id, target.correctionId)
          )
        )
      return room
    })
  )
}
