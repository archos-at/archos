import 'server-only'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import { offsetPageOf, pageOfList, type OffsetPage } from '@/lib/api/offset-page'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isDrawingMeasureEnabled } from '@/lib/authz/feature-flags'
import type { Document } from '@/lib/db/schema/documents'
import type { DocumentRoomCorrectionRow, DocumentRoomPageRow } from '@/lib/db/schema/document-rooms'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import type { DocumentReader } from '@/lib/documents/visibility'
import type { DrawingCalibrationRow } from '@/lib/db/schema/drawing-calibrations'
import { listActiveCalibrationsOfPages, listDrawingCalibrations } from '@/lib/drawing-calibrations/repository'
import { MAX_PAGE_CALIBRATIONS } from '@/lib/drawing-calibrations/wire'
import { measureOnReadDocument } from '@/lib/drawing-tape/service'
import type { MeasureResponse } from '@/lib/drawing-tape/wire'
import { hasPages } from '@/lib/documents/file-surface'
import type { DocumentMetadata } from '@/lib/documents/reconcile-status/reading-metadata'
import { READING_KEY } from '@/lib/files/state-mapping'
import { isUuid } from '@/lib/ids'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { roomListFile, type RoomListFile } from './export'
import { NO_ROOM_TOTALS, roomTotals } from './room-facts'
import { newRoom, outcomeOf, roomView, sameRoom, scaleStateOf, type PeopleNames } from './rooms'
import {
  claimRoomPage,
  correctionsToCarry,
  correctRoom,
  findStoredRoom,
  finishCarry,
  finishRoomPage,
  listRoomPages,
  listReadRoomsOfVersion,
  listRoomsOfPages,
  revertRoomCorrection,
  roomListFacts,
  type RoomVersion,
  type StoredRoom,
} from './repository'
import {
  exportRoomsQuerySchema,
  listRoomsQuerySchema,
  readRoomsRequestSchema,
  ROOM_PAGES_PER_ANSWER,
  revertCorrectionRequestSchema,
  updateRoomRequestSchema,
  type ExportRoomsQuery,
  type ListRoomsQuery,
  type ReadRoomsRequest,
  type RevertCorrectionRequest,
  type RoomPageView,
  type RoomResponse,
  type RoomsListResponse,
  type RoomTotals,
  type StoredMeasurement,
  type StoredNoNumber,
  type UpdateRoomRequest,
} from './wire'

type Place = [number, number]

const MAX_PAGES = 100_000

interface Opened {
  doc: Document
  version: RoomVersion
  reader: DocumentReader
}

function requireEntitlement(session: AuthorizedSession): void {
  if (!isDrawingMeasureEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.drawingMeasure)
}

async function open(session: AuthorizedSession, documentId: string, intent: 'read' | 'write'): Promise<Opened | null> {
  requireEntitlement(session)
  const doc = await getAccessibleDocument(session, documentId, intent)
  const versionId = doc.publishedVersionId ?? null
  if (!versionId || !hasPages(doc)) return null
  const version = { organizationId: session.organizationId, documentId: doc.id, versionId }
  return { doc, version, reader: await shelfReaderFor(session, doc) }
}

async function openForRooms(session: AuthorizedSession, documentId: string, intent: 'read' | 'write'): Promise<Opened> {
  const opened = await open(session, documentId, intent)
  if (!opened) throw new UnprocessableError('Only a file with pages and a version has rooms.', { field: 'document', reason: 'not-a-drawing' })
  return opened
}

type Calibration = Pick<DrawingCalibrationRow, 'id' | 'page' | 'scope'>

/** The calibrations a page's areas stand on, as one key: the page's own and the document's, the oldest first. */
function keyOf(rows: readonly Calibration[], page: number): string {
  return rows
    .filter((row) => row.page === page || row.scope === 'document')
    .slice(0, MAX_PAGE_CALIBRATIONS + 1)
    .map((row) => row.id)
    .sort()
    .join(',')
}

async function calibrationKey({ version, reader }: Opened, page: number): Promise<string> {
  const rows = await listDrawingCalibrations({ ...version, page, status: 'active' }, reader, {
    limit: MAX_PAGE_CALIBRATIONS + 1,
    offset: 0,
  })
  return keyOf(rows, page)
}

async function namesOf(session: AuthorizedSession, rooms: readonly StoredRoom[]): Promise<PeopleNames> {
  if (!rooms.some((stored) => stored.correction)) return new Map()
  return loadOrganizationDirectory(session.organizationId)
}

function pageView(row: DocumentRoomPageRow, rooms: readonly StoredRoom[], calibrations: string, names: PeopleNames): RoomPageView {
  return {
    page: row.page,
    state: row.state,
    stale: row.roomsCalibrations !== null && row.roomsCalibrations !== calibrations,
    scales: row.scales,
    read: row.modelRead,
    capped: row.capped,
    reason: row.reason,
    readAt: row.readAt?.toISOString() ?? null,
    retryAt: (row.state === 'failed' && row.calibrations !== calibrations ? row.readAt : row.retryAt)?.toISOString() ?? null,
    rooms: rooms.filter((stored) => stored.room.pageId === row.id).map((stored) => roomView(stored, names)),
  }
}

async function listed(
  session: AuthorizedSession,
  opened: Opened,
  page?: number,
  window: OffsetPage = { limit: MAX_PAGES, offset: 0 }
): Promise<Omit<RoomsListResponse, 'totals'>> {
  const [all, writable] = await Promise.all([
    listRoomPages(opened.version, opened.reader, page),
    canWriteDocument(session, opened.doc.id),
  ])
  const { rows: pages, nextCursor } = pageOfList(all, window)
  const [rooms, calibrations] = await Promise.all([
    listRoomsOfPages(opened.version, pages, opened.reader),
    listActiveCalibrationsOfPages(opened.version, pages.map((row) => row.page), opened.reader),
  ])
  const names = await namesOf(session, rooms)
  return {
    versionId: opened.version.versionId,
    nextCursor,
    canCorrect: writable,
    pages: pages.map((row) => pageView(row, rooms, keyOf(calibrations, row.page), names)),
  }
}

async function totalsOf({ version, reader }: Opened): Promise<RoomTotals> {
  const read = (await listRoomPages(version, reader)).filter((row) => row.state === 'read')
  if (read.length === 0) return NO_ROOM_TOTALS
  const [rooms, calibrations] = await Promise.all([
    listReadRoomsOfVersion(version, reader),
    listActiveCalibrationsOfPages(version, read.map((row) => row.page), reader),
  ])
  const byPage = Map.groupBy(rooms, (stored) => stored.room.pageId)
  return roomTotals(read.map((row) => pageView(row, byPage.get(row.id) ?? [], keyOf(calibrations, row.page), new Map())))
}

async function answered(session: AuthorizedSession, opened: Opened, page?: number, window?: OffsetPage): Promise<RoomsListResponse> {
  const [listing, totals] = await Promise.all([listed(session, opened, page, window), totalsOf(opened)])
  return { ...listing, totals }
}

export async function listRooms(
  session: AuthorizedSession,
  documentId: string,
  input: ListRoomsQuery
): Promise<RoomsListResponse> {
  const query = listRoomsQuerySchema.parse(input)
  const window = offsetPageOf({ limit: query.limit ?? ROOM_PAGES_PER_ANSWER, cursor: query.cursor })
  const opened = await open(session, documentId, 'read')
  if (!opened) return { versionId: null, nextCursor: null, canCorrect: false, pages: [], totals: NO_ROOM_TOTALS }
  return answered(session, opened, query.page, window)
}

async function measureOutline(
  session: AuthorizedSession,
  doc: Document,
  page: number,
  points: Place[]
): Promise<{ measurement: StoredMeasurement | null; noNumber: StoredNoNumber | null }> {
  const answer = await measureOnReadDocument(session, doc, { page, operation: 'area', points })
  if ('measurement' in answer) return { measurement: answer.measurement, noNumber: null }
  if ('noNumber' in answer) return { measurement: null, noNumber: answer.noNumber }
  throw new UpstreamError('The measuring service answered an area with something else')
}

async function readPage(session: AuthorizedSession, doc: Document, page: number): Promise<MeasureResponse | Error> {
  try {
    return await measureOnReadDocument(session, doc, { page, operation: 'rooms_detected' })
  } catch (error) {
    if (error instanceof UpstreamError || error instanceof ServiceUnavailableError) return error
    throw error
  }
}

async function carryCorrections(session: AuthorizedSession, opened: Opened, page: DocumentRoomPageRow): Promise<number> {
  const previous = await correctionsToCarry(opened.version, page, opened.reader)
  const carried = previous.length === 0 ? 0 : await carryOnto(session, opened, page, previous)
  await finishCarry(opened.version, page)
  return carried
}

async function carryOnto(
  session: AuthorizedSession,
  opened: Opened,
  page: DocumentRoomPageRow,
  previous: readonly DocumentRoomCorrectionRow[]
): Promise<number> {
  const { rooms } = (await listed(session, opened, page.page)).pages[0] ?? { rooms: [] }
  let carried = 0
  for (const old of previous) {
    const target = rooms.find((room) => sameRoom(room, old.premise))
    if (!target) continue
    const measured = await measureOutline(session, opened.doc, page.page, old.outline).catch((error: unknown) => {
      if (error instanceof UpstreamError || error instanceof ServiceUnavailableError) return { measurement: null, noNumber: null }
      throw error
    })
    const premise = { label: target.label, labelAt: target.labelAt }
    const result = await correctRoom(
      opened.version,
      { roomId: target.id, outline: old.outline, ...measured, premise, createdBy: old.createdBy, carriedFrom: old.id },
      null,
      opened.reader
    )
    if (result !== 'conflict') carried += 1
  }
  return carried
}

export async function readRooms(
  session: AuthorizedSession,
  documentId: string,
  input: ReadRoomsRequest
): Promise<RoomsListResponse> {
  const request = readRoomsRequestSchema.parse(input)
  const trigger = request.trigger === 'retry' && actingReaderIsAgent() ? 'agent' : request.trigger
  const opened = await openForRooms(session, documentId, 'read')
  const readTypes = (opened.doc.metadata as { [READING_KEY]?: DocumentMetadata } | null)?.[READING_KEY]?.contentTypes ?? []
  if (readTypes.length > 0 && !readTypes.includes('drawing')) {
    throw new UnprocessableError('This PDF holds no drawing, so it has no rooms to read.', { field: 'document', reason: 'not-a-drawing' })
  }
  const calibrations = await calibrationKey(opened, request.page)
  const claim = await claimRoomPage(
    opened.version,
    { page: request.page, calibrations, trigger },
    opened.reader
  )
  if (!claim.claimed) {
    if (claim.row.carryFrom !== null && claim.row.state !== 'reading') await carryCorrections(session, opened, claim.row)
    return answered(session, opened, request.page)
  }
  const started = Date.now()
  let answer: MeasureResponse | Error
  try {
    answer = await readPage(session, opened.doc, request.page)
  } catch (error) {
    await finishRoomPage(opened.version, claim.row, outcomeOf(error as Error), [])
    throw error
  }
  const rooms = 'rooms' in answer ? answer.rooms.rooms.map(newRoom) : []
  const finished = await finishRoomPage(opened.version, claim.row, outcomeOf(answer), rooms)
  if (finished && finished.page.carryFrom !== null) await carryCorrections(session, opened, finished.page)
  if (finished) {
    captureServer({
      event: 'document_rooms_read',
      distinctId: session.userId,
      organizationId: session.organizationId,
      properties: {
        document_id: opened.doc.id,
        page: request.page,
        outcome: finished.page.state,
        rooms: finished.rooms.length,
        unclosed: finished.rooms.filter((room) => room.outline.length === 0).length,
        disputed: finished.rooms.filter((room) => room.alternative.length > 0).length,
        scale_state: scaleStateOf(finished.rooms),
        read_by_model: finished.page.modelRead,
        again: finished.page.generation > 1,
        trigger,
        ms: Date.now() - started,
      },
    })
  }
  return answered(session, opened, request.page)
}

function corrected(
  session: AuthorizedSession,
  opened: Opened,
  stored: StoredRoom & { page: DocumentRoomPageRow },
  action: 'corrected' | 'undone',
  roomsOnPage: number
): void {
  const readAt = stored.page.readAt?.getTime() ?? Date.now()
  captureServer({
    event: 'document_room_corrected',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: {
      document_id: opened.doc.id,
      page: stored.room.page,
      action,
      seconds_since_read: Math.round((Date.now() - readAt) / 1000),
      rooms_on_page: roomsOnPage,
    },
  })
}

async function storedRoom(opened: Opened, roomId: string): Promise<StoredRoom & { page: DocumentRoomPageRow }> {
  if (!isUuid(roomId)) throw new NotFoundError()
  const stored = await findStoredRoom(opened.version, roomId, opened.reader)
  if (!stored) throw new NotFoundError()
  return stored
}

const roomChanged = () =>
  new ConflictError('Somebody changed this room a moment ago. Look again.', { field: 'expectedRevision', reason: 'room-changed' })

async function roomsOnPage({ version, reader }: Opened, page: number): Promise<number> {
  return (await listRoomsOfPages(version, await listRoomPages(version, reader, page), reader)).length
}

export async function updateRoom(
  session: AuthorizedSession,
  documentId: string,
  roomId: string,
  input: UpdateRoomRequest
): Promise<RoomResponse> {
  const request = updateRoomRequestSchema.parse(input)
  const opened = await openForRooms(session, documentId, 'write')
  const stored = await storedRoom(opened, roomId)
  if (stored.room.revision !== request.expectedRevision) throw roomChanged()
  const measured = await measureOutline(session, opened.doc, stored.room.page, request.points)
  const result = await correctRoom(
    opened.version,
    {
      roomId: stored.room.id,
      outline: request.points,
      ...measured,
      premise: { label: stored.room.label, labelAt: stored.room.labelAt },
      createdBy: session.userId,
    },
    request.expectedRevision,
    opened.reader
  )
  if (result === 'conflict') throw roomChanged()
  corrected(session, opened, stored, 'corrected', await roomsOnPage(opened, stored.room.page))
  return { room: roomView(result, await namesOf(session, [result])) }
}

export async function revertCorrection(
  session: AuthorizedSession,
  documentId: string,
  roomId: string,
  correctionId: string,
  input: RevertCorrectionRequest
): Promise<RoomResponse> {
  const request = revertCorrectionRequestSchema.parse(input)
  const opened = await openForRooms(session, documentId, 'write')
  const stored = await storedRoom(opened, roomId)
  if (!isUuid(correctionId)) throw new NotFoundError()
  const result = await revertRoomCorrection(
    opened.version,
    { roomId: stored.room.id, correctionId, expectedRevision: request.expectedRevision ?? null, revertedBy: session.userId },
    opened.reader
  )
  if (result === 'not-latest') {
    throw new ConflictError('Only the newest correction of a room can be undone.', {
      field: 'correctionId',
      reason: 'not-latest',
    })
  }
  if (result === 'conflict') throw roomChanged()
  const after = await storedRoom(opened, roomId)
  corrected(session, opened, after, 'undone', await roomsOnPage(opened, after.room.page))
  return { room: roomView(after, await namesOf(session, [after])) }
}

export async function exportRooms(
  session: AuthorizedSession,
  documentId: string,
  input: ExportRoomsQuery,
  request?: Request
): Promise<RoomListFile> {
  const query = exportRoomsQuerySchema.parse(input)
  const opened = await openForRooms(session, documentId, 'read')
  const [{ pages }, facts] = await Promise.all([listed(session, opened, query.page), roomListFacts(opened.version, opened.reader)])
  const read = pages.filter((page) => page.rooms.length > 0)
  if (read.length === 0) {
    throw new ConflictError('No page of this drawing has rooms read yet. Read a page first.', { field: 'page', reason: 'not-read' })
  }
  const file = await roomListFile(opened.doc.filename, { ...facts, pages: read })
  const rooms = read.reduce((sum, page) => sum + page.rooms.length, 0)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'document.rooms.exported',
    targetType: 'document',
    targetId: opened.doc.id,
    metadata: { format: 'xlsx', pages: read.length, rooms },
    request,
  })
  captureServer({
    event: 'report_exported',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { kind: 'room_list', format: 'xlsx', document_id: opened.doc.id, pages: read.length, rooms },
  })
  return file
}
