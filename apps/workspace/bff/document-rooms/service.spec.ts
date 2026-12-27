/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: vi.fn(() => false) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/can-write', () => ({ canWriteDocument: vi.fn(async () => true) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({
  shelfReaderFor: vi.fn(async (session: { userId: string }) => ({ kind: 'member', userId: session.userId })),
}))
vi.mock('@/lib/drawing-calibrations/repository', () => ({
  listActiveCalibrationsOfPages: vi.fn(async () => []),
  listDrawingCalibrations: vi.fn(async () => []),
}))
vi.mock('@/lib/drawing-tape/service', () => ({ measureOnReadDocument: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(
    async () => new Map([['user_anna', { userId: 'user_anna', name: 'Anna Berger' }]])
  ),
}))
vi.mock('./export', () => ({
  roomListFile: vi.fn(async (filename: string) => ({ filename: `${filename}.xlsx`, mediaType: 'xlsx', bytes: new Uint8Array([1]) })),
}))
vi.mock('./repository', () => ({
  claimRoomPage: vi.fn(),
  correctionsToCarry: vi.fn(async () => []),
  correctRoom: vi.fn(),
  findStoredRoom: vi.fn(),
  finishCarry: vi.fn(),
  finishRoomPage: vi.fn(),
  listReadRoomsOfVersion: vi.fn(async () => []),
  listRoomPages: vi.fn(async () => []),
  listRoomsOfPages: vi.fn(async () => []),
  revertRoomCorrection: vi.fn(),
  roomListFacts: vi.fn(async () => ({ version: 3, storeys: new Map([[1, 'ground']]) })),
}))

import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ConflictError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import type { DocumentRoomCorrectionRow, DocumentRoomPageRow, DocumentRoomRow } from '@/lib/db/schema/document-rooms'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { listActiveCalibrationsOfPages, listDrawingCalibrations } from '@/lib/drawing-calibrations/repository'
import { measureOnReadDocument } from '@/lib/drawing-tape/service'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type { DetectedRoom, TapeMeasurement } from '@/lib/drawing-tape/wire'
import {
  claimRoomPage,
  correctionsToCarry,
  correctRoom,
  findStoredRoom,
  finishCarry,
  finishRoomPage,
  listReadRoomsOfVersion,
  listRoomPages,
  listRoomsOfPages,
  revertRoomCorrection,
} from './repository'
import { roomListFile } from './export'
import { exportRooms, listRooms, readRooms, revertCorrection, updateRoom } from './service'

type Place = [number, number]

const DOC_ID = '11111111-1111-4111-8111-111111111111'
const VERSION_ID = '22222222-2222-4222-8222-222222222222'
const ROOM_ID = '33333333-3333-4333-8333-333333333333'
const CORRECTION_ID = '44444444-4444-4444-8444-444444444444'
const SQUARE: Place[] = [
  [0.1, 0.1],
  [0.3, 0.1],
  [0.3, 0.3],
  [0.1, 0.3],
]

const session = (featureFlags: string[] = ['drawing-measure']) =>
  ({ userId: 'user_1', organizationId: 'org_1', role: 'member', permissions: [], featureFlags }) as Partial<AuthorizedSession> as AuthorizedSession

const doc = (overrides: Partial<Document> = {}) =>
  ({ id: DOC_ID, organizationId: 'org_1', filename: 'EG_Grundriss.pdf', publishedVersionId: VERSION_ID, ...overrides }) as Partial<Document> as Document

const measurement = (value: number): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.2,
  high: value + 0.2,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  verdict: null,
  reasons: [],
  points: SQUARE,
})

const page = (overrides: Partial<DocumentRoomPageRow> = {}): DocumentRoomPageRow => ({
  id: 'page-1',
  organizationId: 'org_1',
  documentId: DOC_ID,
  versionId: VERSION_ID,
  page: 1,
  state: 'read',
  generation: 1,
  calibrations: '',
  scales: [],
  modelRead: true,
  capped: false,
  reason: null,
  trigger: 'opened',
  startedAt: new Date('2026-12-01T10:00:00Z'),
  readAt: new Date('2026-12-01T10:00:04Z'),
  roomsGeneration: 1,
  roomsCalibrations: '',
  carryFrom: null,
  attempts: 0,
  retryAt: null,
  ...overrides,
})

const room = (overrides: Partial<DocumentRoomRow> = {}): DocumentRoomRow => ({
  id: ROOM_ID,
  organizationId: 'org_1',
  documentId: DOC_ID,
  versionId: VERSION_ID,
  pageId: 'page-1',
  page: 1,
  generation: 1,
  position: 0,
  label: '1.01',
  name: 'Klasse',
  use: null,
  labelAt: [0.2, 0.2],
  outline: SQUARE,
  alternative: [],
  method: 'walls',
  stamp: ['1.01'],
  printedArea: null,
  stampsInside: 1,
  measurement: measurement(62.4),
  noNumber: null,
  revision: 1,
  createdAt: new Date('2026-12-01T10:00:04Z'),
  ...overrides,
})

const correction = (overrides: Partial<DocumentRoomCorrectionRow> = {}): DocumentRoomCorrectionRow => ({
  id: CORRECTION_ID,
  organizationId: 'org_1',
  documentId: DOC_ID,
  versionId: VERSION_ID,
  roomId: ROOM_ID,
  outline: SQUARE,
  measurement: measurement(48.1),
  noNumber: null,
  premise: { label: '1.01', labelAt: [0.2, 0.2] },
  carriedFrom: null,
  carryOutcome: null,
  createdBy: 'user_1',
  createdAt: new Date('2026-12-02T09:00:00Z'),
  revertedAt: null,
  revertedBy: null,
  ...overrides,
})

const detected = (label: string, at: Place): DetectedRoom => ({
  points: SQUARE,
  labelAt: at,
  label,
  stamp: [label],
  printedArea: null,
  stampsInside: 1,
  method: 'walls',
  measurement: measurement(62.4),
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('REQUIRE_AUTH', 'true')
  vi.mocked(getAccessibleDocument).mockResolvedValue(doc())
  vi.mocked(listRoomPages).mockResolvedValue([])
  vi.mocked(listRoomsOfPages).mockResolvedValue([])
  vi.mocked(correctionsToCarry).mockResolvedValue([])
  vi.mocked(listDrawingCalibrations).mockResolvedValue([])
  vi.mocked(listReadRoomsOfVersion).mockResolvedValue([])
  vi.mocked(listActiveCalibrationsOfPages).mockResolvedValue([])
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('listing the rooms of a drawing', () => {
  it('needs the measuring entitlement', async () => {
    await expect(listRooms(session([]), DOC_ID, {})).rejects.toBeInstanceOf(FeatureDisabledError)
  })

  it('lists nothing for a document without pages', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(doc({ filename: 'Haus.ifc', contentType: 'application/octet-stream' }))
    expect(await listRooms(session(), DOC_ID, {})).toEqual({
      versionId: null,
      nextCursor: null,
      canCorrect: false,
      pages: [],
      totals: {
        pages: 0,
        rooms: 0,
        sum: 0,
        measured: 0,
        outdoorSum: 0,
        outdoorRooms: 0,
        withoutArea: 0,
        stamps: 0,
        stampsFit: 0,
      },
    })
    expect(listRoomPages).not.toHaveBeenCalled()
  })

  it('says a page is stale once the scale of the page changed since it was read', async () => {
    vi.mocked(listRoomPages).mockResolvedValue([page({ calibrations: 'cal-a', roomsCalibrations: 'cal-a' })])
    vi.mocked(listRoomsOfPages).mockResolvedValue([{ room: room(), correction: null }])
    vi.mocked(listActiveCalibrationsOfPages).mockResolvedValue([
      { id: 'cal-b', page: 1, scope: 'page' },
    ] as never)
    const listed = await listRooms(session(), DOC_ID, { page: 1 })
    expect(listed).toMatchObject({ versionId: VERSION_ID, canCorrect: true, pages: [{ page: 1, state: 'read', stale: true }] })
    expect(listed.pages[0].rooms).toHaveLength(1)
  })

  it('answers a failed page as due once its scale changed since it failed, which the next read takes up', async () => {
    const failedAt = new Date('2026-12-11T10:00:00.000Z')
    vi.mocked(listRoomPages).mockResolvedValue([
      page({ state: 'failed', calibrations: 'cal-a', readAt: failedAt, retryAt: new Date('2026-12-11T10:30:00.000Z') }),
    ])
    vi.mocked(listActiveCalibrationsOfPages).mockResolvedValue([{ id: 'cal-b', page: 1, scope: 'page' }] as never)
    expect((await listRooms(session(), DOC_ID, { page: 1 })).pages).toMatchObject([{ state: 'failed', retryAt: failedAt.toISOString() }])

    vi.mocked(listActiveCalibrationsOfPages).mockResolvedValue([{ id: 'cal-a', page: 1, scope: 'page' }] as never)
    expect((await listRooms(session(), DOC_ID, { page: 1 })).pages).toMatchObject([{ retryAt: '2026-12-11T10:30:00.000Z' }])
  })

  it('counts the rooms of every page read, whichever page one answer lists, in one query for the version', async () => {
    const pages = [
      page(),
      page({ id: 'page-2', page: 2 }),
      page({ id: 'page-3', page: 3, state: 'reading', readAt: null }),
    ]
    vi.mocked(listRoomPages).mockImplementation(async (_version, _reader, number) =>
      pages.filter((row) => number === undefined || row.page === number)
    )
    const stored = [
      { room: room({ printedArea: '62,40 m²' }), correction: null },
      {
        room: room({
          id: 'room-2',
          pageId: 'page-2',
          page: 2,
          use: 'balcony',
          measurement: measurement(6.004),
        }),
        correction: null,
      },
      {
        room: room({ id: 'room-3', pageId: 'page-2', page: 2, measurement: null }),
        correction: null,
      },
    ]
    vi.mocked(listRoomsOfPages).mockResolvedValue(stored)
    vi.mocked(listReadRoomsOfVersion).mockResolvedValue(stored)
    const listed = await listRooms(session(), DOC_ID, { page: 1 })
    expect(listed.pages.map((shown) => shown.page)).toEqual([1])
    expect(listed.totals).toEqual({
      pages: 2,
      rooms: 3,
      sum: 62.4,
      measured: 1,
      outdoorSum: 6,
      outdoorRooms: 1,
      withoutArea: 1,
      stamps: 1,
      stampsFit: 1,
    })
    expect(vi.mocked(listRoomsOfPages).mock.calls.map((call) => call[1].map((row) => row.page))).toEqual([[1]])
    expect(listReadRoomsOfVersion).toHaveBeenCalledTimes(1)
    expect(vi.mocked(listActiveCalibrationsOfPages).mock.calls.map((call) => call[1])).toContainEqual([1, 2])
  })

  it('names who corrected a room, and asks the directory only when a room was corrected', async () => {
    vi.mocked(listRoomPages).mockResolvedValue([page()])
    vi.mocked(listRoomsOfPages).mockResolvedValue([{ room: room(), correction: null }])
    await listRooms(session(), DOC_ID, { page: 1 })
    expect(loadOrganizationDirectory).not.toHaveBeenCalled()

    vi.mocked(listRoomsOfPages).mockResolvedValue([
      { room: room(), correction: correction({ createdBy: 'user_anna' }) },
    ])
    const listed = await listRooms(session(), DOC_ID, { page: 1 })
    expect(listed.pages[0].rooms[0].correction).toMatchObject({
      by: 'user_anna',
      byName: 'Anna Berger',
      carried: false,
    })
    expect(loadOrganizationDirectory).toHaveBeenCalledWith('org_1')
  })

  it('pages by pages read, and hands on where the next answer starts', async () => {
    vi.mocked(listRoomPages).mockResolvedValue([1, 2, 3].map((number) => page({ id: `page-${number}`, page: number })))
    const first = await listRooms(session(), DOC_ID, { limit: 2 })
    expect(first.pages.map((read) => read.page)).toEqual([1, 2])
    expect(first.nextCursor).toBe('2')
    const second = await listRooms(session(), DOC_ID, { limit: 2, cursor: first.nextCursor ?? undefined })
    expect(second.pages.map((read) => read.page)).toEqual([3])
    expect(second.nextCursor).toBeNull()
  })
})

describe('reading the rooms of a page', () => {
  it('refuses a document without pages', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(doc({ filename: 'Notizen.txt', contentType: 'text/plain' }))
    await expect(readRooms(session(), DOC_ID, { page: 1 })).rejects.toBeInstanceOf(UnprocessableError)
  })

  it('refuses a PDF whose reading found no drawing in it', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(doc({ metadata: { filesReading: { contentTypes: ['text'] } } }))
    await expect(readRooms(session(), DOC_ID, { page: 1 })).rejects.toMatchObject({
      status: 422,
      details: { reason: 'not-a-drawing' },
    })
    expect(claimRoomPage).not.toHaveBeenCalled()
  })

  it('answers what was read without reading again', async () => {
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: false, row: page() })
    vi.mocked(listRoomPages).mockResolvedValue([page()])
    await readRooms(session(), DOC_ID, { page: 1 })
    expect(measureOnReadDocument).not.toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('reads, stores the rooms in order and tells analytics once', async () => {
    const claimed = page({ state: 'reading', readAt: null })
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: true, row: claimed })
    vi.mocked(measureOnReadDocument).mockResolvedValue({
      rooms: { rooms: [detected('1.01', [0.2, 0.2]), detected('1.02', [0.6, 0.2])], scales: [], capped: false, read: true },
    })
    vi.mocked(finishRoomPage).mockImplementation(async (_version, _claimed, outcome, rooms) => ({
      page: page(outcome),
      rooms: rooms.map((stored, position) => room({ ...stored, position })),
    }))
    await readRooms(session(), DOC_ID, { page: 1, trigger: 'agent' })

    expect(measureOnReadDocument).toHaveBeenCalledWith(expect.anything(), expect.anything(), { page: 1, operation: 'rooms_detected' })
    const [, , outcome, rooms] = vi.mocked(finishRoomPage).mock.calls[0]
    expect(outcome).toMatchObject({ state: 'read', modelRead: true })
    expect(rooms.map((stored) => stored.label)).toEqual(['1.01', '1.02'])
    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({
      event: 'document_rooms_read',
      properties: { document_id: DOC_ID, page: 1, outcome: 'read', rooms: 2, again: false, trigger: 'agent', scale_state: 'verified' },
    })
  })

  it('keeps a failed reading as failed, so the next one reads again', async () => {
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: true, row: page({ state: 'reading', readAt: null }) })
    vi.mocked(measureOnReadDocument).mockRejectedValue(new UpstreamError('the engine is away'))
    vi.mocked(finishRoomPage).mockResolvedValue({ page: page({ state: 'failed' }), rooms: [] })
    await readRooms(session(), DOC_ID, { page: 1 })
    expect(vi.mocked(finishRoomPage).mock.calls[0][2]).toMatchObject({ state: 'failed', reason: 'the engine is away', retryable: true })
  })

  it('answers when a failed page is read again on its own, and takes a person’s press to read it now', async () => {
    const retryAt = new Date('2026-12-11T10:05:00.000Z')
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: true, row: page({ state: 'reading', readAt: null }) })
    vi.mocked(measureOnReadDocument).mockRejectedValue(new UpstreamError('the engine is away'))
    vi.mocked(finishRoomPage).mockResolvedValue({ page: page({ state: 'failed', retryAt }), rooms: [] })
    vi.mocked(listRoomPages).mockResolvedValue([page({ state: 'failed', retryAt })])
    const answer = await readRooms(session(), DOC_ID, { page: 1, trigger: 'retry' })

    expect(vi.mocked(claimRoomPage).mock.calls[0][1]).toMatchObject({ page: 1, trigger: 'retry' })
    expect(answer.pages).toMatchObject([{ page: 1, state: 'failed', retryAt: '2026-12-11T10:05:00.000Z' }])
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({ properties: { trigger: 'retry', outcome: 'failed' } })
  })

  it('reads any agent’s retry at the agent’s pace, ours or an outside one, never as a person’s press', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValueOnce(true)
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: true, row: page({ state: 'reading', readAt: null }) })
    vi.mocked(measureOnReadDocument).mockRejectedValue(new UpstreamError('the engine is away'))
    vi.mocked(finishRoomPage).mockResolvedValue({ page: page({ state: 'failed' }), rooms: [] })
    await readRooms(session(), DOC_ID, { page: 1, trigger: 'retry' })

    expect(vi.mocked(claimRoomPage).mock.calls[0][1]).toMatchObject({ page: 1, trigger: 'agent' })
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({ properties: { trigger: 'agent' } })
  })

  it('marks the page failed and passes on an error it does not expect', async () => {
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: true, row: page({ state: 'reading', readAt: null }) })
    vi.mocked(measureOnReadDocument).mockRejectedValue(new Error('boom'))
    vi.mocked(finishRoomPage).mockResolvedValue(null)
    await expect(readRooms(session(), DOC_ID, { page: 1 })).rejects.toThrow('boom')
    expect(vi.mocked(finishRoomPage).mock.calls[0][2]).toMatchObject({ state: 'failed', retryable: false })
  })

  it('applies a person’s correction again to the same room of a reading again', async () => {
    const again = page({ generation: 2, calibrations: 'cal-b', roomsGeneration: 2, roomsCalibrations: 'cal-b', carryFrom: 1 })
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: true, row: page({ state: 'reading', readAt: null, generation: 2 }) })
    vi.mocked(measureOnReadDocument)
      .mockResolvedValueOnce({ rooms: { rooms: [detected('1.01', [0.2, 0.2])], scales: [], capped: false } })
      .mockResolvedValueOnce({ measurement: measurement(48.1) })
    vi.mocked(finishRoomPage).mockResolvedValue({ page: again, rooms: [room({ generation: 2 })] })
    vi.mocked(listRoomPages).mockResolvedValue([again])
    vi.mocked(listRoomsOfPages).mockResolvedValue([{ room: room({ id: 'room-new', generation: 2 }), correction: null }])
    vi.mocked(correctionsToCarry).mockResolvedValue([correction({ id: 'correction-old' })])
    vi.mocked(correctRoom).mockResolvedValue({ room: room(), correction: correction() })

    await readRooms(session(), DOC_ID, { page: 1 })

    expect(correctRoom).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ roomId: 'room-new', carriedFrom: 'correction-old', measurement: expect.objectContaining({ value: 48.1 }) }),
      null,
      expect.anything()
    )
    expect(finishCarry).toHaveBeenCalledWith(expect.anything(), again)
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({ properties: { again: true } })
  })

  it('takes up a carry that stopped halfway when the page is opened next, without reading it again', async () => {
    const pending = page({ generation: 2, roomsGeneration: 2, carryFrom: 1 })
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: false, row: pending })
    vi.mocked(measureOnReadDocument).mockResolvedValue({ measurement: measurement(48.1) })
    vi.mocked(listRoomPages).mockResolvedValue([pending])
    vi.mocked(listRoomsOfPages).mockResolvedValue([{ room: room({ id: 'room-new', generation: 2 }), correction: null }])
    vi.mocked(correctionsToCarry).mockResolvedValue([correction({ id: 'correction-old' })])
    vi.mocked(correctRoom).mockResolvedValue({ room: room(), correction: correction() })

    await readRooms(session(), DOC_ID, { page: 1 })

    expect(correctRoom).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ carriedFrom: 'correction-old' }),
      null,
      expect.anything()
    )
    expect(finishCarry).toHaveBeenCalledWith(expect.anything(), pending)
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('leaves a carry to the read that holds the page', async () => {
    vi.mocked(claimRoomPage).mockResolvedValue({ claimed: false, row: page({ state: 'reading', readAt: null, generation: 3, roomsGeneration: 2, carryFrom: 1 }) })
    await readRooms(session(), DOC_ID, { page: 1 })
    expect(correctionsToCarry).not.toHaveBeenCalled()
  })
})

describe('correcting a room', () => {
  const points: Place[] = [
    [0.1, 0.1],
    [0.25, 0.1],
    [0.25, 0.3],
  ]

  beforeEach(() => {
    vi.mocked(findStoredRoom).mockResolvedValue({ room: room({ revision: 2 }), page: page(), correction: null })
    vi.mocked(measureOnReadDocument).mockResolvedValue({ measurement: measurement(40) })
  })

  it('measures the new outline and keeps it as a correction', async () => {
    vi.mocked(correctRoom).mockResolvedValue({ room: room({ revision: 3 }), correction: correction({ outline: points }) })
    const { room: view } = await updateRoom(session(), DOC_ID, ROOM_ID, { points, expectedRevision: 2 })
    expect(getAccessibleDocument).toHaveBeenCalledWith(expect.anything(), DOC_ID, 'write')
    expect(measureOnReadDocument).toHaveBeenCalledWith(expect.anything(), expect.anything(), { page: 1, operation: 'area', points })
    expect(correctRoom).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ roomId: ROOM_ID, outline: points, premise: { label: '1.01', labelAt: [0.2, 0.2] }, createdBy: 'user_1' }),
      2,
      expect.anything()
    )
    expect(view).toMatchObject({ points, revision: 3, correction: { id: CORRECTION_ID } })
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({ event: 'document_room_corrected', properties: { action: 'corrected' } })
  })

  it('counts the rooms of the corrected room’s page only, and nothing across the document', async () => {
    vi.mocked(correctRoom).mockResolvedValue({ room: room({ revision: 3 }), correction: correction({ outline: points }) })
    await updateRoom(session(), DOC_ID, ROOM_ID, { points, expectedRevision: 2 })
    expect(vi.mocked(listRoomPages).mock.calls.map((call) => call[2])).toEqual([1])
    expect(listDrawingCalibrations).not.toHaveBeenCalled()
    expect(listReadRoomsOfVersion).not.toHaveBeenCalled()
  })

  it('refuses a room somebody changed since it was read, before measuring', async () => {
    await expect(updateRoom(session(), DOC_ID, ROOM_ID, { points, expectedRevision: 1 })).rejects.toBeInstanceOf(ConflictError)
    expect(measureOnReadDocument).not.toHaveBeenCalled()
  })

  it('refuses when somebody changed it while it was measured', async () => {
    vi.mocked(correctRoom).mockResolvedValue('conflict')
    await expect(updateRoom(session(), DOC_ID, ROOM_ID, { points, expectedRevision: 2 })).rejects.toMatchObject({
      details: { reason: 'room-changed' },
    })
  })

  it('finds no room of another reading', async () => {
    vi.mocked(findStoredRoom).mockResolvedValue(null)
    await expect(updateRoom(session(), DOC_ID, ROOM_ID, { points, expectedRevision: 2 })).rejects.toMatchObject({ status: 404 })
  })
})

describe('undoing a correction', () => {
  beforeEach(() => {
    vi.mocked(findStoredRoom).mockResolvedValue({ room: room({ revision: 3 }), page: page(), correction: correction() })
  })

  it('undoes the newest one and shows the room as it is now', async () => {
    vi.mocked(revertRoomCorrection).mockResolvedValue(room({ revision: 4 }))
    vi.mocked(findStoredRoom)
      .mockResolvedValueOnce({ room: room({ revision: 3 }), page: page(), correction: correction() })
      .mockResolvedValueOnce({ room: room({ revision: 4 }), page: page(), correction: null })
    const { room: view } = await revertCorrection(session(), DOC_ID, ROOM_ID, CORRECTION_ID, { expectedRevision: 3 })
    expect(revertRoomCorrection).toHaveBeenCalledWith(
      expect.anything(),
      { roomId: ROOM_ID, correctionId: CORRECTION_ID, expectedRevision: 3, revertedBy: 'user_1' },
      expect.anything()
    )
    expect(view).toMatchObject({ revision: 4, points: SQUARE, correction: null })
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({ properties: { action: 'undone' } })
  })

  it('refuses one that is not the newest', async () => {
    vi.mocked(revertRoomCorrection).mockResolvedValue('not-latest')
    await expect(revertCorrection(session(), DOC_ID, ROOM_ID, CORRECTION_ID, {})).rejects.toMatchObject({
      details: { reason: 'not-latest' },
    })
  })
})

describe('exporting the room list', () => {
  it('lists the pages read, and records the export in the audit log and in analytics', async () => {
    vi.mocked(listRoomPages).mockResolvedValue([page(), page({ id: 'page-2', page: 2 })])
    vi.mocked(listRoomsOfPages).mockResolvedValue([{ room: room(), correction: null }])
    const file = await exportRooms(session(), DOC_ID, {})
    expect(file.filename).toBe('EG_Grundriss.pdf.xlsx')
    const [, roomList] = vi.mocked(roomListFile).mock.calls[0]
    expect(roomList.pages.map((read) => read.page)).toEqual([1])
    expect(roomList).toMatchObject({ version: 3, storeys: new Map([[1, 'ground']]) })
    expect(vi.mocked(captureServer).mock.calls[0][0]).toMatchObject({
      event: 'report_exported',
      properties: { kind: 'room_list', format: 'xlsx', document_id: DOC_ID, pages: 1, rooms: 1 },
    })
    expect(vi.mocked(recordAuditEvent).mock.calls[0][0]).toMatchObject({
      action: 'document.rooms.exported',
      targetType: 'document',
      targetId: DOC_ID,
      metadata: { format: 'xlsx', pages: 1, rooms: 1 },
    })
  })

  it('asks for the scales of every page at once, and holds each page to its own', async () => {
    const pages = [1, 2, 3].map((number) => page({ id: `page-${number}`, page: number, roomsCalibrations: `cal-${number}` }))
    vi.mocked(listRoomPages).mockResolvedValue(pages)
    vi.mocked(listRoomsOfPages).mockResolvedValue(pages.map((row) => ({ room: room({ id: `room-${row.page}`, pageId: row.id, page: row.page }), correction: null })))
    vi.mocked(listActiveCalibrationsOfPages).mockResolvedValue([
      { id: 'cal-1', page: 1, scope: 'page' },
      { id: 'cal-new', page: 2, scope: 'page' },
      { id: 'cal-3', page: 3, scope: 'page' },
    ] as never)
    await exportRooms(session(), DOC_ID, {})

    expect(vi.mocked(listActiveCalibrationsOfPages).mock.calls.map((call) => call[1])).toEqual([[1, 2, 3]])
    expect(listDrawingCalibrations).not.toHaveBeenCalled()
    expect(vi.mocked(roomListFile).mock.calls[0][1].pages.map((read) => read.stale)).toEqual([false, true, false])
  })

  it('refuses while no page has rooms read, and records nothing', async () => {
    await expect(exportRooms(session(), DOC_ID, {})).rejects.toMatchObject({ status: 409, details: { reason: 'not-read' } })
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})
