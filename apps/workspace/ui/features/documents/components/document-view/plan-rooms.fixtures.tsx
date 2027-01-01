import { useEffect, useMemo, useState, type JSX } from 'react'
import { expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { recordingClient } from '@/test-utils/calibration-sheet'
import { roomTotals } from '@/lib/document-rooms/room-facts'
import type {
  RoomPageView,
  RoomsListResponse,
  RoomTotals,
  RoomView,
} from '@/lib/document-rooms/wire'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { useReviewCalibration } from '../../hooks/use-review-calibration'
import { IDLE_TAPE } from '../../hooks/use-sheet-tape'
import type { ReviewTool } from '../../lib/review-types'
import { ReviewStageContext, type StageBounds } from '../review/review-stage'
import { PlanRoomSheet, PlanRoomsLayer } from './plan-rooms'
import { RoomsScaleLine, scaleCheck } from './rooms-scale'
import { RoomsDetails } from './rooms-table'
import { usePlanRooms } from './use-plan-rooms'

type Place = [number, number]

export const BOX = 1000

export const square = (x: number, y: number, size: number): Place[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
]

export const measurement = (
  value: number,
  overrides: Partial<TapeMeasurement> = {}
): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.25,
  high: value + 0.25,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  printedCheck: null,
  verdict: null,
  reasons: [],
  points: [],
  ...overrides,
})

export const room = (overrides: Partial<RoomView> = {}): RoomView => ({
  id: 'room-1',
  page: 1,
  label: '1.01',
  name: 'Küche',
  use: null,
  points: square(0.1, 0.1, 0.3),
  labelAt: [0.25, 0.25],
  method: 'walls',
  alternative: [],
  stamp: ['1.01', 'Küche', '24,10 m²'],
  printedArea: '24,10 m²',
  stampsInside: 1,
  measurement: measurement(24.104),
  noNumber: null,
  revision: 1,
  correction: null,
  ...overrides,
})

export const KITCHEN = room()
export const LIVING = room({
  id: 'room-2',
  label: '1.02',
  name: 'Wohnen',
  points: square(0.5, 0.1, 0.4),
  labelAt: [0.7, 0.3],
  stamp: ['1.02'],
  printedArea: '31,40 m²',
  measurement: measurement(31.4),
})
export const BATH = room({
  id: 'room-3',
  label: '1.03',
  name: 'Bad',
  points: square(0.1, 0.6, 0.2),
  labelAt: [0.2, 0.7],
  stamp: ['1.03'],
  printedArea: null,
  measurement: measurement(6.2),
})

export const failedPage = (retryInMs: number | null, extra: Partial<RoomPageView> = {}): RoomPageView => ({
  ...read([]),
  state: 'failed',
  reason: 'The engine is away',
  retryAt: retryInMs === null ? null : new Date(Date.now() + retryInMs).toISOString(),
  ...extra,
})

export const read = (rooms: RoomView[], number = 1): RoomPageView => ({
  page: number,
  state: 'read',
  stale: false,
  scales: [{ ratio: 100, basis: 'title block' }],
  read: true,
  capped: false,
  reason: null,
  readAt: '2026-12-10T09:00:00.000Z',
  retryAt: null,
  rooms,
})

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

export interface Sent {
  method: string
  url: string
  body: unknown
}

const CORRECTED = { by: 'user_me', byName: null, at: '2026-12-11T09:00:00.000Z', carried: false }

/** The rooms API of one document, answering as the BFF does; what the view sent is recorded in order. */
export function serve(
  rooms: RoomView[],
  {
    readOnOpen = false,
    onOpen,
    readHeld,
    canCorrect = true,
    conflict = false,
    totals,
    nextCursor = null,
    correctedArea,
    tableGates = [],
  }: {
    readOnOpen?: boolean
    onOpen?: RoomPageView[]
    readHeld?: Promise<unknown>
    canCorrect?: boolean
    conflict?: boolean
    totals?: RoomTotals
    nextCursor?: string | null
    correctedArea?: number
    tableGates?: readonly Promise<unknown>[]
  } = {}
): Sent[] {
  let held: RoomPageView[] = onOpen ?? (readOnOpen ? [] : [read(rooms)])
  const sent: Sent[] = []
  let tables = 0
  const hold = (next: RoomView) => {
    held = held.map((page) => ({
      ...page,
      rooms: page.rooms.map((shown) => (shown.id === next.id ? next : shown)),
    }))
    return json({ room: next })
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : null
    sent.push({ method, url, body })
    const listed = (cursor: string | null = null) =>
      json({
        versionId: 'ver-1',
        nextCursor: cursor,
        canCorrect,
        pages: held,
        totals: totals ?? roomTotals(held),
      } satisfies RoomsListResponse)
    if (url.includes('/calibrations'))
      return json({ calibrations: [], nextCursor: null, versionId: 'ver-1', canCalibrate: true })
    if (url.endsWith('/rooms/read')) {
      await readHeld
      held = [read(rooms)]
      return listed()
    }
    const corrected = url.match(/\/rooms\/(room-\d)$/)
    if (corrected && method === 'PATCH') {
      if (conflict)
        return json(
          {
            error: 'changed',
            code: 'conflict',
            details: { field: 'expectedRevision', reason: 'room-changed' },
          },
          409
        )
      const before = rooms.find((entry) => entry.id === corrected[1]) as RoomView
      const { points, expectedRevision } = body as { points: Place[]; expectedRevision: number }
      return hold({
        ...before,
        points,
        revision: expectedRevision + 1,
        correction: { id: 'cor-1', ...CORRECTED },
        measurement:
          correctedArea === undefined ? before.measurement : measurement(correctedArea),
      })
    }
    const reverted = url.match(/\/rooms\/(room-\d)\/corrections\/[^/]+\/revert$/)
    if (reverted) {
      const before = rooms.find((entry) => entry.id === reverted[1]) as RoomView
      return hold({
        ...before,
        correction: null,
        revision: (body as { expectedRevision: number }).expectedRevision + 1,
      })
    }
    if (url.includes('/rooms') && url.includes('limit=')) await tableGates[tables++]
    if (url.includes('/rooms')) return listed(url.includes('limit=') ? nextCursor : null)
    return json({}, 404)
  })
  return sent
}

const NO_TAPE = { load: () => {}, targetsOf: () => null }
const NO_MARKS: [] = []

/** The plan's page with its overlay, „Maßstab prüfen“ and Details, as the document view composes them. */
function RoomsOnPlan({
  narrow,
  measureOffered,
}: {
  narrow: boolean
  measureOffered: boolean
}): JSX.Element {
  const [details, setDetails] = useState(false)
  const [tool, setTool] = useState<ReviewTool>('select')
  const [client] = useState(() => recordingClient().client)
  const calibration = useReviewCalibration(
    { documentId: 'doc-1', load: 'ready', tool, me: 'user_me', annotations: NO_MARKS, tape: IDLE_TAPE },
    { client, eager: true }
  )
  const review = useMemo(
    () => ({ tool, draft: null, selectedId: null, select: () => {}, setDraft: () => {} }),
    [tool]
  )
  const rooms = usePlanRooms({
    documentId: 'doc-1',
    enabled: true,
    review,
    calibrations: calibration.calibrations,
    me: 'user_me',
    narrow,
    details: setDetails,
    planFocus: null,
  })
  const { see } = rooms
  useEffect(() => see(1), [see])
  const scaleTool = measureOffered ? { hold: () => setTool('measure') } : null
  const checkScale = scaleCheck(calibration, scaleTool)
  return (
    <div data-testid="document-view" className="relative">
      <output data-testid="tool-in-hand">{tool}</output>
      <output data-testid="scale-setting">{String(calibration.setting)}</output>
      <output data-testid="scale-open">{String(calibration.open)}</output>
      <button type="button" data-testid="take-measure" onClick={() => setTool('measure')}>
        take Messen
      </button>
      <RoomsScaleLine rooms={rooms} page={1} calibration={calibration} tool={scaleTool} />
      <div data-testid="pdf-scroll" tabIndex={0}>
        <div data-testid="sheet">
          <canvas />
          <div className="pointer-events-none absolute inset-0 z-20">
            <PlanRoomsLayer
              page={1}
              rooms={rooms}
              tape={NO_TAPE}
              active={tool === 'select'}
              cardBeside={!narrow}
              checkScale={checkScale}
            />
          </div>
        </div>
      </div>
      {narrow && <PlanRoomSheet rooms={rooms} checkScale={checkScale} />}
      {details && (
        <aside data-testid="details">
          <RoomsDetails rooms={rooms} />
        </aside>
      )}
      <button type="button" data-testid="open-details" onClick={() => setDetails(true)}>
        open details
      </button>
    </div>
  )
}

export async function planWithRooms({
  narrow = false,
  measureOffered = true,
  stage = null as StageBounds | null,
} = {}): Promise<HTMLElement> {
  render(
    <ReviewStageContext.Provider value={stage}>
      <RoomsOnPlan narrow={narrow} measureOffered={measureOffered} />
    </ReviewStageContext.Provider>
  )
  const layer = await screen.findByTestId('plan-rooms-1')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: BOX,
    height: BOX,
    right: BOX,
    bottom: BOX,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect)
  return screen.getByTestId('sheet')
}

export const on = (x: number, y: number, pointerType = 'mouse') => ({
  clientX: x * BOX,
  clientY: y * BOX,
  pointerType,
  pointerId: 1,
  button: 0,
})

/** Waits for the page's rooms: reading starts once the page stayed in view a moment. */
export async function rest(sheet: HTMLElement, x: number, y: number, said: string): Promise<void> {
  await waitFor(
    () => {
      fireEvent.pointerMove(sheet, on(x, y))
      expect(screen.getByTestId('plan-room-rest')).toHaveTextContent(said)
    },
    { timeout: 3000 }
  )
}

export async function open(
  sheet: HTMLElement,
  x: number,
  y: number,
  pointerType = 'mouse'
): Promise<HTMLElement> {
  await waitFor(
    () => {
      fireEvent.pointerDown(sheet, on(x, y, pointerType))
      fireEvent.click(sheet, on(x, y, pointerType))
      expect(screen.getByRole('region', { name: /^Room / })).toBeInTheDocument()
    },
    { timeout: 3000 }
  )
  return screen.getByRole('region', { name: /^Room / })
}
