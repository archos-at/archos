// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ServiceUnavailableError, UpstreamError } from '@/lib/api/errors'
import type { DocumentRoomCorrectionRow, DocumentRoomRow } from '@/lib/db/schema/document-rooms'
import type { DetectedRoom, TapeMeasurement } from '@/lib/drawing-tape/wire'
import { newRoom, outcomeOf, roomView, sameRoom, scaleStateOf } from './rooms'

type Place = [number, number]

const SQUARE: Place[] = [
  [0.1, 0.1],
  [0.3, 0.1],
  [0.3, 0.3],
  [0.1, 0.3],
]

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

const detected = (overrides: Partial<DetectedRoom> = {}): DetectedRoom => ({
  points: SQUARE,
  labelAt: [0.2, 0.2],
  label: '1.01',
  name: 'Klasse',
  stamp: ['1.01', 'Klasse', '62,40 m²'],
  printedArea: '62,40 m²',
  stampsInside: 1,
  measurement: measurement(62.4),
  ...overrides,
})

const stored = (overrides: Partial<DocumentRoomRow> = {}): DocumentRoomRow => ({
  id: 'room-1',
  organizationId: 'org_1',
  documentId: 'doc-1',
  versionId: 'version-1',
  pageId: 'page-1',
  page: 2,
  generation: 1,
  position: 0,
  label: '1.01',
  name: 'Klasse',
  use: null,
  labelAt: [0.2, 0.2],
  outline: SQUARE,
  alternative: [
    [0.1, 0.1],
    [0.35, 0.1],
    [0.35, 0.3],
  ],
  method: 'walls',
  stamp: ['1.01'],
  printedArea: '62,40 m²',
  stampsInside: 1,
  measurement: measurement(62.4),
  noNumber: null,
  revision: 3,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  ...overrides,
})

const correction = (overrides: Partial<DocumentRoomCorrectionRow> = {}): DocumentRoomCorrectionRow => ({
  id: 'correction-1',
  organizationId: 'org_1',
  documentId: 'doc-1',
  versionId: 'version-1',
  roomId: 'room-1',
  outline: [
    [0.1, 0.1],
    [0.25, 0.1],
    [0.25, 0.3],
    [0.1, 0.3],
  ],
  measurement: measurement(48.1),
  noNumber: null,
  premise: { label: '1.01', labelAt: [0.2, 0.2] },
  carriedFrom: null,
  carryOutcome: null,
  createdBy: 'user_1',
  createdAt: new Date('2026-12-02T09:30:00Z'),
  revertedAt: null,
  revertedBy: null,
  ...overrides,
})

describe('a room as stored', () => {
  it('keeps what the reader found, with the reading it came from and the other outline in doubt', () => {
    const alternative: Place[] = [
      [0.1, 0.1],
      [0.4, 0.1],
      [0.4, 0.3],
    ]
    expect(newRoom(detected({ method: 'weights', alternative }))).toMatchObject({
      label: '1.01',
      name: 'Klasse',
      use: null,
      outline: SQUARE,
      alternative,
      method: 'weights',
      printedArea: '62,40 m²',
      measurement: { value: 62.4 },
      noNumber: null,
    })
  })

  it('stores a room of a reader that names no method with no alternative', () => {
    expect(newRoom(detected())).toMatchObject({ method: null, alternative: [] })
  })
})

describe('the outcome of a reading', () => {
  it('is read, with the scales and whether the model read the sheet', () => {
    const answer = { rooms: { rooms: [], scales: [{ ratio: 100, basis: 'title block' }], capped: false, read: true } }
    expect(outcomeOf(answer)).toEqual({
      state: 'read',
      scales: [{ ratio: 100, basis: 'title block' }],
      modelRead: true,
      capped: false,
      reason: null,
      retryable: false,
    })
  })

  it('names a scan and a sheet too dense to read apart from a failure', () => {
    const noNumber = (code: 'scan' | 'too_dense' | 'other') => ({
      noNumber: { code, reason: `because ${code}`, remedy: '', scaleState: null, candidates: [] },
    })
    expect(outcomeOf(noNumber('scan'))).toMatchObject({ state: 'scan', reason: 'because scan' })
    expect(outcomeOf(noNumber('too_dense'))).toMatchObject({ state: 'too_dense', reason: 'because too_dense' })
    expect(outcomeOf(noNumber('other'))).toMatchObject({ state: 'failed', reason: 'because other' })
  })

  it('fails with the reason the service gave, cut to what the row holds', () => {
    expect(outcomeOf(new UpstreamError('x'.repeat(1500)))).toMatchObject({ state: 'failed' })
    expect(outcomeOf(new UpstreamError('x'.repeat(1500))).reason).toHaveLength(1000)
  })

  it('tries again later only when the engine was away, never after an answer it could not use', () => {
    expect(outcomeOf(new UpstreamError('away')).retryable).toBe(true)
    expect(outcomeOf(new ServiceUnavailableError('busy')).retryable).toBe(true)
    expect(outcomeOf(new Error('boom')).retryable).toBe(false)
    expect(outcomeOf({ noNumber: { code: 'other', reason: 'r', remedy: '', scaleState: null, candidates: [] } }).retryable).toBe(false)
  })
})

describe('the room a person sees', () => {
  it('is the reading while nobody corrected it, the other outline included', () => {
    expect(roomView({ room: stored(), correction: null })).toMatchObject({
      id: 'room-1',
      points: SQUARE,
      alternative: stored().alternative,
      measurement: { value: 62.4 },
      revision: 3,
      correction: null,
    })
  })

  it('is the correction once a person drew one, with who and when, and no doubt left', () => {
    const view = roomView(
      { room: stored(), correction: correction() },
      new Map([['user_1', { name: 'Anna Berger' }]])
    )
    expect(view).toMatchObject({
      points: correction().outline,
      alternative: [],
      measurement: { value: 48.1 },
      correction: {
        id: 'correction-1',
        by: 'user_1',
        byName: 'Anna Berger',
        at: '2026-12-02T09:30:00.000Z',
        carried: false,
      },
    })
    expect(roomView({ room: stored(), correction: correction() }).correction?.byName).toBeNull()
  })

  it('says a correction was carried from an earlier reading', () => {
    const carried = correction({ carriedFrom: 'correction-0', carryOutcome: 'applied' })
    expect(roomView({ room: stored(), correction: carried }).correction?.carried).toBe(true)
  })
})

describe('the room a correction belongs to on a reading again', () => {
  const premise = { label: '1.01', labelAt: [0.2, 0.2] as Place }

  it('is the room of the same label printed in the same place', () => {
    expect(sameRoom({ label: '1.01', labelAt: [0.202, 0.201], points: [] }, premise)).toBe(true)
  })

  it('is the room of the same label whose outline holds where the label was', () => {
    expect(sameRoom({ label: '1.01', labelAt: [0.15, 0.15], points: SQUARE }, premise)).toBe(true)
  })

  it('is never a room of another label, nor one far off', () => {
    expect(sameRoom({ label: '1.02', labelAt: [0.2, 0.2], points: SQUARE }, premise)).toBe(false)
    expect(sameRoom({ label: '1.01', labelAt: [0.6, 0.6], points: [] }, premise)).toBe(false)
  })
})

describe('the scale state of a reading', () => {
  it('is the first room’s that has one', () => {
    const uncalibrated = { code: 'uncalibrated' as const, reason: '', remedy: '', scaleState: 'uncalibrated' as const, candidates: [] }
    expect(scaleStateOf([{ measurement: null, noNumber: null }, { measurement: null, noNumber: uncalibrated }])).toBe('uncalibrated')
    expect(scaleStateOf([{ measurement: measurement(10), noNumber: null }])).toBe('verified')
    expect(scaleStateOf([])).toBeNull()
  })
})
