import 'server-only'
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { documents } from '@/lib/db/schema/documents'
import { documentPageMap } from '@/lib/db/schema/document-page-map'
import { documentVersions } from '@/lib/db/schema/document-versions'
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
export const RETRY_AFTER_MS = [60_000, 5 * 60_000, 30 * 60_000] as const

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
          eq(documentRooms.generation, documentRoomPages.roomsGeneration),
          visible(version, reader)
        )
      )
      .orderBy(asc(documentRooms.page), asc(documentRooms.position))
  )
  const corrections = await correctionsOfVersion(version, reader)
  return rooms.map(({ room }) => ({ room, correction: corrections.get(room.id) ?? null }))
}

export async function listReadRoomsOfVersion(version: RoomVersion, reader: DocumentReader): Promise<StoredRoom[]> {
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
          eq(documentRooms.versionId, version.versionId),
          eq(documentRoomPages.state, 'read'),
          eq(documentRooms.generation, documentRoomPages.roomsGeneration),
          visible(version, reader)
        )
      )
      .orderBy(asc(documentRooms.page), asc(documentRooms.position))
  )
  if (rooms.length === 0) return []
  const corrections = await correctionsOfVersion(version, reader)
  return rooms.map(({ room }) => ({ room, correction: corrections.get(room.id) ?? null }))
}

async function correctionsOfVersion(version: RoomVersion, reader: DocumentReader): Promise<Map<string, DocumentRoomCorrectionRow>> {
  const db = getDb()
  const rows = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .selectDistinctOn([documentRoomCorrections.roomId], { row: documentRoomCorrections })
      .from(documentRoomCorrections)
      .innerJoin(documents, eq(documents.id, documentRoomCorrections.documentId))
      .where(
        and(
          eq(documentRoomCorrections.organizationId, version.organizationId),
          eq(documentRoomCorrections.documentId, version.documentId),
          eq(documentRoomCorrections.versionId, version.versionId),
          isNull(documentRoomCorrections.revertedAt),
          visible(version, reader)
        )
      )
      .orderBy(documentRoomCorrections.roomId, desc(documentRoomCorrections.createdAt), desc(documentRoomCorrections.id))
  )
  return new Map(rows.map(({ row }) => [row.roomId, row]))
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
          eq(documentRooms.generation, documentRoomPages.roomsGeneration),
          visible(version, reader)
        )
      )
      .limit(1)
  )
  if (!found) return null
  const corrections = await activeCorrections(version, [found.room.id], reader)
  return { room: found.room, page: found.page, correction: corrections.get(found.room.id) ?? null }
}

export interface RoomListFacts {
  version: number | null
  storeys: Map<number, string>
}

export async function roomListFacts(version: RoomVersion, reader: DocumentReader): Promise<RoomListFacts> {
  const db = getDb()
  return withTenant({ organizationId: version.organizationId }, async () => {
    const [published] = await db
      .select({ number: documentVersions.versionNumber })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(
        and(
          eq(documentVersions.organizationId, version.organizationId),
          eq(documentVersions.id, version.versionId),
          visible(version, reader)
        )
      )
      .limit(1)
    const storeys = await db
      .select({ page: documentPageMap.page, storey: documentPageMap.storey })
      .from(documentPageMap)
      .innerJoin(documents, eq(documents.id, documentPageMap.documentId))
      .where(
        and(
          eq(documentPageMap.organizationId, version.organizationId),
          eq(documentPageMap.documentId, version.documentId),
          isNotNull(documentPageMap.storey),
          visible(version, reader)
        )
      )
    return {
      version: published?.number ?? null,
      storeys: new Map(storeys.flatMap(({ page, storey }) => (storey ? [[page, storey] as const] : []))),
    }
  })
}

export interface PageClaim {
  page: number
  calibrations: string
  trigger: RoomReadTrigger
}

export type Claimed = { claimed: true; row: DocumentRoomPageRow } | { claimed: false; row: DocumentRoomPageRow }

function readAgain(row: DocumentRoomPageRow, claim: PageClaim, now: number): boolean {
  if (row.state === 'reading') return now - row.startedAt.getTime() > READING_TAKEN_OVER_MS
  if (row.calibrations !== claim.calibrations) return true
  if (row.state === 'failed' && claim.trigger === 'retry') return true
  return row.retryAt !== null && now >= row.retryAt.getTime()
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
        retryAt: null,
      }
      const [row] = current
        ? await tx
            .update(documentRoomPages)
            .set({
              ...reading,
              generation: current.row.generation + 1,
              attempts: current.row.calibrations === claim.calibrations && claim.trigger !== 'retry' ? current.row.attempts : 0,
            })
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
  retryable: boolean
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

function afterAttempt(claimed: DocumentRoomPageRow, { state, retryable }: PageOutcome, now: number) {
  if (state === 'read') {
    return {
      roomsGeneration: claimed.generation,
      roomsCalibrations: claimed.calibrations,
      carryFrom: sql<number | null>`coalesce(${documentRoomPages.carryFrom}, ${documentRoomPages.roomsGeneration})`,
      attempts: 0,
      retryAt: null,
    }
  }
  if (state !== 'failed') return { attempts: 0, retryAt: null }
  const wait = retryable ? RETRY_AFTER_MS[claimed.attempts] : undefined
  return { attempts: claimed.attempts + 1, retryAt: wait === undefined ? null : new Date(now + wait) }
}

export async function finishRoomPage(
  version: RoomVersion,
  claimed: DocumentRoomPageRow,
  outcome: PageOutcome,
  rooms: readonly NewRoom[],
  now = Date.now()
): Promise<{ page: DocumentRoomPageRow; rooms: DocumentRoomRow[] } | null> {
  const db = getDb()
  const { retryable: _retryable, ...stated } = outcome
  return withTenant({ organizationId: version.organizationId }, () =>
    db.transaction(async (tx) => {
      const [page] = await tx
        .update(documentRoomPages)
        .set({ ...stated, ...afterAttempt(claimed, outcome, now), readAt: sql`now()` })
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

const carried = alias(documentRoomCorrections, 'carried')
const carriedOnto = alias(documentRooms, 'carried_onto')

export async function correctionsToCarry(
  version: RoomVersion,
  page: DocumentRoomPageRow,
  reader: DocumentReader
): Promise<DocumentRoomCorrectionRow[]> {
  const { carryFrom, roomsGeneration } = page
  if (carryFrom === null || roomsGeneration === null) return []
  const db = getDb()
  const rows = await withTenant({ organizationId: version.organizationId }, () =>
    db
      .selectDistinctOn([documentRoomCorrections.roomId], { row: documentRoomCorrections, generation: documentRooms.generation })
      .from(documentRoomCorrections)
      .innerJoin(documentRooms, eq(documentRooms.id, documentRoomCorrections.roomId))
      .innerJoin(documents, eq(documents.id, documentRoomCorrections.documentId))
      .where(
        and(
          eq(documentRoomCorrections.organizationId, version.organizationId),
          eq(documentRooms.pageId, page.id),
          gte(documentRooms.generation, carryFrom),
          lt(documentRooms.generation, roomsGeneration),
          isNull(documentRoomCorrections.revertedAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(carried)
              .innerJoin(carriedOnto, eq(carriedOnto.id, carried.roomId))
              .where(
                and(
                  eq(carried.organizationId, version.organizationId),
                  eq(carried.carriedFrom, documentRoomCorrections.id),
                  eq(carriedOnto.pageId, page.id),
                  eq(carriedOnto.generation, roomsGeneration)
                )
              )
          ),
          visible(version, reader)
        )
      )
      .orderBy(documentRoomCorrections.roomId, desc(documentRoomCorrections.createdAt), desc(documentRoomCorrections.id))
  )
  return rows
    .sort((a, b) => a.generation - b.generation || a.row.createdAt.getTime() - b.row.createdAt.getTime())
    .map(({ row }) => row)
}

export async function finishCarry(version: RoomVersion, page: DocumentRoomPageRow): Promise<void> {
  const { carryFrom, roomsGeneration } = page
  if (carryFrom === null || roomsGeneration === null) return
  const db = getDb()
  await withTenant({ organizationId: version.organizationId }, () =>
    db
      .update(documentRoomPages)
      .set({ carryFrom: null })
      .where(
        and(
          eq(documentRoomPages.organizationId, version.organizationId),
          eq(documentRoomPages.id, page.id),
          eq(documentRoomPages.roomsGeneration, roomsGeneration),
          eq(documentRoomPages.carryFrom, carryFrom)
        )
      )
  )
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

async function shownRoom(
  tx: DbTransaction,
  version: RoomVersion,
  roomId: string,
  reader: DocumentReader
): Promise<{ revision: number } | undefined> {
  const [shown] = await tx
    .select({ revision: documentRooms.revision })
    .from(documentRooms)
    .innerJoin(documentRoomPages, eq(documentRoomPages.id, documentRooms.pageId))
    .innerJoin(documents, eq(documents.id, documentRooms.documentId))
    .where(
      and(
        eq(documentRooms.organizationId, version.organizationId),
        eq(documentRooms.documentId, version.documentId),
        eq(documentRooms.id, roomId),
        eq(documentRooms.generation, documentRoomPages.roomsGeneration),
        visible(version, reader)
      )
    )
    .limit(1)
    .for('update', { of: [documentRooms, documentRoomPages] })
  return shown
}

export async function correctRoom(
  version: RoomVersion,
  correction: NewCorrection,
  expectedRevision: number | null,
  reader: DocumentReader
): Promise<Corrected> {
  const db = getDb()
  return withTenant({ organizationId: version.organizationId }, () =>
    db.transaction(async (tx): Promise<Corrected> => {
      const shown = await shownRoom(tx, version, correction.roomId, reader)
      if (!shown || (expectedRevision !== null && shown.revision !== expectedRevision)) return 'conflict'
      const [row] = await tx
        .insert(documentRoomCorrections)
        .values({
          ...version,
          roomId: correction.roomId,
          outline: correction.outline,
          measurement: correction.measurement,
          noNumber: correction.noNumber,
          premise: correction.premise,
          createdBy: correction.createdBy,
          carriedFrom: correction.carriedFrom ?? null,
          carryOutcome: correction.carriedFrom ? 'applied' : null,
        })
        .onConflictDoNothing()
        .returning()
      if (!row) return 'conflict'
      const [room] = await tx
        .update(documentRooms)
        .set({ revision: sql`${documentRooms.revision} + 1` })
        .where(and(eq(documentRooms.organizationId, version.organizationId), eq(documentRooms.id, correction.roomId)))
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
      const shown = await shownRoom(tx, version, target.roomId, reader)
      if (!shown || (target.expectedRevision !== null && shown.revision !== target.expectedRevision)) return 'conflict'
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
        .where(and(eq(documentRooms.organizationId, version.organizationId), eq(documentRooms.id, target.roomId)))
        .returning()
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
