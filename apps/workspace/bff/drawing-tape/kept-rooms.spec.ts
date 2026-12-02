/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/authz/feature-flags', async (original) => ({
  ...(await original<typeof import('@/lib/authz/feature-flags')>()),
  isDrawingMeasureEnabled: vi.fn(() => true),
}))
vi.mock('./service', () => ({ measureOnReadDocument: vi.fn() }))
vi.mock('@/lib/annotations/annotation-access', async (original) => ({
  ...(await original<typeof import('@/lib/annotations/annotation-access')>()),
  requireWritableDocument: vi.fn(async () => DOC),
}))
vi.mock('@/lib/annotations/repository', () => ({ insertDocumentAnnotations: vi.fn() }))
vi.mock('@/lib/annotations/annotation-events', () => ({ announce: vi.fn(), markEvent: vi.fn() }))
vi.mock('@/lib/annotations/annotation-notifications', () => ({ traceSet: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { ConflictError, UnprocessableError } from '@/lib/api/errors'
import { isDrawingMeasureEnabled } from '@/lib/authz/feature-flags'
import { announce } from '@/lib/annotations/annotation-events'
import { insertDocumentAnnotations } from '@/lib/annotations/repository'
import type { Document } from '@/lib/db/schema/documents'
import { keepDetectedRooms } from './kept-rooms'
import { measureOnReadDocument } from './service'
import { MAX_KEPT_ROOMS, type DetectedRoom, type KeepRoomsRequest, type MeasureResponse, type TapeRooms } from './wire'

const DOC = { id: 'doc_1', publishedVersionId: 'ver_2', projectId: 'proj_1' } as Partial<Document> as Document
const SESSION = { userId: 'user_1', organizationId: 'org_1', featureFlags: ['drawing-measure'] } as unknown as AuthorizedSession

const POINTS: [number, number][] = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.2], [0.1, 0.2]]
const measured: DetectedRoom = {
  points: POINTS,
  labelAt: [0.2, 0.15],
  stamp: ['Living'],
  printedArea: '12,00 m2',
  stampsInside: 1,
  measurement: {
    quantity: 'area',
    value: 12,
    unit: 'm2',
    low: 11.7,
    high: 12.3,
    provenance: 'vector_verified',
    scaleState: 'verified',
    scaleRatio: 100,
    printed: null,
    printedCheck: { text: '12,00 m2', agrees: true },
    perimeter: 14,
    verdict: null,
    reasons: [],
    points: POINTS,
    room: ['Living'],
  },
}
const unmeasured: DetectedRoom = {
  points: POINTS,
  labelAt: [0.2, 0.15],
  stamp: [],
  printedArea: null,
  stampsInside: 0,
  noNumber: { code: 'uncalibrated', reason: 'no scale', remedy: 'set one', scaleState: 'uncalibrated', candidates: [] },
}
const FOUND: TapeRooms = { rooms: [measured, unmeasured], scales: [{ ratio: 100, basis: 'x' }], capped: false }
const ROOMS: MeasureResponse = { rooms: FOUND }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(isDrawingMeasureEnabled).mockReturnValue(true)
  vi.mocked(measureOnReadDocument).mockResolvedValue(ROOMS)
  vi.mocked(insertDocumentAnnotations).mockImplementation(async ({ marks }) =>
    marks.map((mark, index) => ({ ...mark, id: `mark_${index}`, status: 'open' })) as never
  )
})

describe('keeping detected rooms', () => {
  it('detects the page once on the server and keeps each measured room as a polygon with its reading', async () => {
    const kept = await keepDetectedRooms(SESSION, 'doc_1', {
      page: 2,
      versionId: 'ver_2',
      rooms: [
        { index: 0, at: [0.2, 0.15], body: ' Living ' },
        { index: 1, at: [0.2, 0.15], body: 'Room 2' },
        { index: 7, at: [0.5, 0.5], body: 'Room 8' },
      ],
    })

    expect(measureOnReadDocument).toHaveBeenCalledTimes(1)
    expect(measureOnReadDocument).toHaveBeenCalledWith(SESSION, DOC, { page: 2, operation: 'rooms_detected' })
    const [{ marks }] = vi.mocked(insertDocumentAnnotations).mock.calls[0]
    expect(marks).toEqual([
      expect.objectContaining({
        page: 2,
        shape: 'polygon',
        x: 0.1,
        y: 0.1,
        points: POINTS,
        kind: 'hint',
        body: 'Living',
        reading: { value: 12, unit: 'm2', low: 11.7, high: 12.3, provenance: 'vector_verified', scaleState: 'verified', scaleRatio: 100, printed: null },
      }),
    ])
    expect(kept).toEqual({
      kept: 1,
      annotationIds: ['mark_0'],
      skipped: [
        { index: 1, reason: 'no-number' },
        { index: 7, reason: 'not-found' },
      ],
    })
    expect(announce).toHaveBeenCalledWith(SESSION, 'doc_1', ['mark_0'], 'created', expect.objectContaining({ kind: 'person' }))
  })

  it('writes nothing when no room has a number', async () => {
    const kept = await keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_2', rooms: [{ index: 1, at: [0.2, 0.15], body: 'Room 2' }] })

    expect(kept).toEqual({ kept: 0, annotationIds: [], skipped: [{ index: 1, reason: 'no-number' }] })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('refuses a page the engine finds no rooms on, with its code', async () => {
    vi.mocked(measureOnReadDocument).mockResolvedValue({
      noNumber: { code: 'scan', reason: 'a scan', remedy: 'look', scaleState: null, candidates: [] },
    })

    await expect(keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_2', rooms: [{ index: 0, at: [0.2, 0.15], body: 'x' }] })).rejects.toBeInstanceOf(
      UnprocessableError
    )
  })

  it('skips a room whose index now names another room, so a mark never carries the wrong room', async () => {
    const moved: DetectedRoom = { ...measured, labelAt: [0.6, 0.4] }
    vi.mocked(measureOnReadDocument).mockResolvedValue({ rooms: { ...FOUND, rooms: [moved, measured] } })

    const kept = await keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_2', rooms: [{ index: 0, at: [0.2, 0.15], body: 'Living' }] })

    expect(kept).toEqual({ kept: 0, annotationIds: [], skipped: [{ index: 0, reason: 'changed' }] })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('refuses a keep that does not name the version its rooms were detected on', async () => {
    const unnamed = { page: 1, rooms: [{ index: 0, at: [0.2, 0.15], body: 'x' }] } as unknown as KeepRoomsRequest

    await expect(keepDetectedRooms(SESSION, 'doc_1', unnamed)).rejects.toThrow()
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('refuses a keep for a version older than the one the document now shows', async () => {
    const stale = keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_1', rooms: [{ index: 0, at: [0.2, 0.15], body: 'x' }] })

    await expect(stale).rejects.toBeInstanceOf(ConflictError)
    expect(measureOnReadDocument).not.toHaveBeenCalled()
    await expect(
      keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_2', rooms: [{ index: 0, at: [0.2, 0.15], body: 'x' }] })
    ).resolves.toMatchObject({ kept: 1 })
  })

  it('takes at most every room a page can hold and a body each', async () => {
    const many = Array.from({ length: MAX_KEPT_ROOMS + 1 }, (_, index) => ({ index, at: [0.2, 0.15] as [number, number], body: 'x' }))

    await expect(keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_2', rooms: many })).rejects.toThrow()
    await expect(keepDetectedRooms(SESSION, 'doc_1', { page: 1, versionId: 'ver_2', rooms: [{ index: 0, at: [0.2, 0.15], body: '  ' }] })).rejects.toThrow()
  })
})
