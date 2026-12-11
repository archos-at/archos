import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect, useState, type JSX } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { recordingClient } from '@/test-utils/calibration-sheet'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import { useReviewCalibration } from '../../hooks/use-review-calibration'
import { PlanRoomSheet, PlanRoomsLayer } from './plan-rooms'
import { RoomsScaleLine } from './rooms-scale'
import { RoomsDetails } from './rooms-table'
import { usePlanRooms } from './use-plan-rooms'

const capture = vi.hoisted(() => vi.fn())
vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: capture,
}))
const download = vi.hoisted(() => vi.fn(async () => ({ saved: true as const })))
vi.mock('@/lib/browser-download', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/browser-download')>()),
  downloadFetched: download,
}))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))

type Place = [number, number]
const BOX = 1000
const square = (x: number, y: number, size: number): Place[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
]

const measurement = (value: number, overrides: Partial<TapeMeasurement> = {}): TapeMeasurement => ({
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

const room = (overrides: Partial<RoomView> = {}): RoomView => ({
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

const KITCHEN = room()
const LIVING = room({ id: 'room-2', label: '1.02', name: 'Wohnen', points: square(0.5, 0.1, 0.4), labelAt: [0.7, 0.3], stamp: ['1.02'], printedArea: '31,40 m²', measurement: measurement(31.4) })
const BATH = room({ id: 'room-3', label: '1.03', name: 'Bad', points: square(0.1, 0.6, 0.2), labelAt: [0.2, 0.7], stamp: ['1.03'], printedArea: null, measurement: measurement(6.2) })

const read = (rooms: RoomView[], number = 1): RoomPageView => ({
  page: number,
  state: 'read',
  stale: false,
  scales: [{ ratio: 100, basis: 'title block' }],
  read: true,
  capped: false,
  reason: null,
  readAt: '2026-12-10T09:00:00.000Z',
  rooms,
})

const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

interface Sent {
  method: string
  url: string
  body: unknown
}

function serve(rooms: RoomView[], { readOnOpen = false, canCorrect = true } = {}) {
  let held: RoomPageView[] = readOnOpen ? [] : [read(rooms)]
  const sent: Sent[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : null
    sent.push({ method, url, body })
    const listed = () => json({ versionId: 'ver-1', nextCursor: null, canCorrect, pages: held })
    if (url.includes('/calibrations')) return json({ calibrations: [], nextCursor: null, versionId: 'ver-1', canCalibrate: true })
    if (url.endsWith('/rooms/read')) {
      held = [read(rooms)]
      return listed()
    }
    const corrected = url.match(/\/rooms\/(room-\d)$/)
    if (corrected && method === 'PATCH') {
      const before = rooms.find((entry) => entry.id === corrected[1]) as RoomView
      const { points, expectedRevision } = body as { points: Place[]; expectedRevision: number }
      return json({ room: { ...before, points, revision: expectedRevision + 1, correction: { id: 'cor-1', by: 'user_me', at: '2026-12-11T09:00:00.000Z', carried: false } } })
    }
    const reverted = url.match(/\/rooms\/(room-\d)\/corrections\/cor-1\/revert$/)
    if (reverted) {
      const before = rooms.find((entry) => entry.id === reverted[1]) as RoomView
      return json({ room: { ...before, revision: (body as { expectedRevision: number }).expectedRevision + 1 } })
    }
    if (url.includes('/rooms')) return listed()
    return json({}, 404)
  })
  return sent
}

const NO_REVIEW: Parameters<typeof usePlanRooms>[0]['review'] = {
  tool: 'select',
  draft: null,
  selectedId: null,
  select: () => {},
  setDraft: () => {},
}
const PEOPLE = { me: 'user_me', nameOf: (userId: string) => (userId === 'user_anna' ? 'Anna Berger' : null) }
const NO_TAPE = { load: () => {}, targetsOf: () => null }

/** The plan's page with its overlay, „Maßstab prüfen“, and Details, as the document view composes them. */
function RoomsOnPlan({ narrow = false }: { narrow?: boolean }): JSX.Element {
  const [details, setDetails] = useState(false)
  const [client] = useState(() => recordingClient().client)
  const calibration = useReviewCalibration(
    { documentId: 'doc-1', load: 'ready', tool: 'select', me: 'user_me', annotations: [] },
    { client, eager: true }
  )
  const rooms = usePlanRooms({
    documentId: 'doc-1',
    enabled: true,
    review: NO_REVIEW,
    calibrations: [],
    people: PEOPLE,
    narrow,
    details: setDetails,
    planFocus: null,
  })
  const { see } = rooms
  useEffect(() => see(1), [see])
  return (
    <div data-testid="view" className="relative">
      <RoomsScaleLine rooms={rooms} page={1} calibration={calibration} />
      <div data-testid="sheet">
        <canvas />
        <div className="pointer-events-none absolute inset-0 z-20">
          <PlanRoomsLayer page={1} rooms={rooms} tape={NO_TAPE} active cardBeside={!narrow} />
        </div>
      </div>
      {narrow && <PlanRoomSheet rooms={rooms} />}
      {details && (
        <aside data-testid="details">
          <RoomsDetails rooms={rooms} />
        </aside>
      )}
      <button type="button" onClick={() => setDetails(true)}>
        open details
      </button>
    </div>
  )
}

async function planWithRooms(narrow = false): Promise<HTMLElement> {
  render(<RoomsOnPlan narrow={narrow} />)
  const layer = await screen.findByTestId('plan-rooms-1')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: BOX, height: BOX, right: BOX, bottom: BOX, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect)
  return screen.getByTestId('sheet')
}

const on = (x: number, y: number) => ({ clientX: x * BOX, clientY: y * BOX, pointerType: 'mouse', pointerId: 1, button: 0 })

async function rest(sheet: HTMLElement, x: number, y: number, said: string) {
  await waitFor(() => {
    fireEvent.pointerMove(sheet, on(x, y))
    expect(screen.getByTestId('plan-room-rest')).toHaveTextContent(said)
  })
}

async function open(sheet: HTMLElement, x: number, y: number) {
  await waitFor(() => {
    fireEvent.pointerDown(sheet, on(x, y))
    fireEvent.click(sheet, on(x, y))
    expect(screen.getByRole('region', { name: /^Room / })).toBeInTheDocument()
  })
}

beforeEach(() => {
  capture.mockReset()
  download.mockClear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('the rooms of a plan', () => {
  it('reads the rooms when the page opens', async () => {
    const sent = serve([KITCHEN, LIVING, BATH], { readOnOpen: true })
    const sheet = await planWithRooms()
    await rest(sheet, 0.25, 0.25, '1.01 Küche · 24.10 m²')

    expect(sent.find((call) => call.url.endsWith('/rooms/read'))).toEqual({
      method: 'POST',
      url: '/api/documents/doc-1/rooms/read',
      body: { page: 1, trigger: 'opened' },
    })
  })

  it('shows a room’s name and area while the pointer rests on it, the smallest room under the pointer', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await rest(sheet, 0.25, 0.25, '1.01 Küche · 24.10 m²')
    await rest(sheet, 0.7, 0.3, '1.02 Wohnen · 31.40 m²')
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
  })

  it('opens the room’s card and its corners on a click, in neutral ink, and says where it opened', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)

    const card = screen.getByTestId('plan-room-card')
    expect(within(card).getByRole('heading')).toHaveTextContent('1.01 Küche · 24.10 m²')
    expect(screen.getAllByTestId('plan-room-corner')).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: /^Corner \d of 1\.01 Küche$/ })).toHaveLength(4)
    expect(capture).toHaveBeenCalledWith('document_room_opened', { from: 'plan', document_id: 'doc-1', page: 1 })

    fireEvent.click(within(card).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
  })

  it('sends a dragged corner as the room’s correction, and „Undo“ reverts it', async () => {
    const sent = serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, on(0.05, 0.1))
    expect(screen.getByTestId('plan-room-live-area')).toHaveTextContent('26.11 m²')
    fireEvent.pointerUp(corner, on(0.05, 0.1))

    const card = screen.getByTestId('plan-room-card')
    expect(await within(card).findByText('Corrected by you')).toBeInTheDocument()
    expect(sent.find((call) => call.method === 'PATCH')).toEqual({
      method: 'PATCH',
      url: '/api/documents/doc-1/rooms/room-1',
      body: { points: [[0.05, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]], expectedRevision: 1 },
    })

    fireEvent.click(within(card).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(within(card).queryByText('Corrected by you')).toBeNull())
    expect(sent.find((call) => call.url.endsWith('/revert'))).toEqual({
      method: 'POST',
      url: '/api/documents/doc-1/rooms/room-1/corrections/cor-1/revert',
      body: { expectedRevision: 2 },
    })
    expect(screen.getByTestId('plan-room-selected')).toHaveAttribute('data-points', '0.1,0.1 0.4,0.1 0.4,0.4 0.1,0.4')
  })

  it('offers no corners to a reader who may not correct', async () => {
    serve([KITCHEN], { canCorrect: false })
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    expect(screen.queryByTestId('plan-room-corner')).toBeNull()
  })

  it('says „differs“ in ink when the printed stamp disagrees, and nothing when it agrees', async () => {
    serve([room({ measurement: measurement(23.5) }), LIVING])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    const stamp = screen.getByTestId('plan-room-stamp')
    expect(stamp).toHaveTextContent('Stamp 24,10 m² · differs')
    expect(stamp.className).toContain('text-foreground')
    expect(stamp.className).not.toMatch(/warning|ochre|destructive/)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await open(sheet, 0.7, 0.3)
    expect(screen.queryByTestId('plan-room-stamp')).toBeNull()
  })

  it('opens „All rooms“ from the card as the table in Details, with its total and the Excel export', async () => {
    const sent = serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    fireEvent.click(screen.getByRole('button', { name: 'All rooms' }))

    const details = await screen.findByTestId('details')
    expect(within(details).getByTestId('rooms-details-summary')).toHaveTextContent('3 rooms · 61.70 m²')
    const table = await within(details).findByTestId('rooms-table')
    expect(within(table).getAllByTestId('rooms-table-row')).toHaveLength(3)
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent(/^Total\s*61\.70 m²$/)
    expect(sent.some((call) => call.url === '/api/documents/doc-1/rooms?limit=20')).toBe(true)

    const excel = within(table).getByRole('button', { name: 'As Excel' })
    fireEvent.click(excel)
    expect(download).toHaveBeenCalledWith('/api/documents/doc-1/rooms/export', 'rooms.xlsx')
    await waitFor(() => expect(excel).toBeEnabled())

    fireEvent.click(within(table).getAllByTestId('rooms-table-row')[1])
    expect(screen.getByTestId('plan-room-card')).toHaveTextContent('1.02 Wohnen')
    expect(capture).toHaveBeenLastCalledWith('document_room_opened', { from: 'table', document_id: 'doc-1', page: 1 })
  })

  it('opens the same table from its row in Details', async () => {
    serve([KITCHEN, LIVING, BATH])
    await planWithRooms()
    fireEvent.click(screen.getByRole('button', { name: 'open details' }))
    const details = screen.getByTestId('details')
    fireEvent.click(await within(details).findByRole('button', { name: 'All rooms' }))
    expect(await within(details).findByTestId('rooms-table')).toBeInTheDocument()
    expect(within(details).getByRole('button', { name: 'As Excel' })).toBeInTheDocument()
  })

  it('names the scale the room stamps fit inside „Check the scale“, once a room’s area is shown', async () => {
    const estimated = (value: number) => measurement(value, { scaleState: 'estimated', low: value - 1, high: value + 1 })
    serve([
      room({ measurement: estimated(20), printedArea: '20,52 m²' }),
      room({ id: 'room-2', points: square(0.5, 0.1, 0.4), measurement: estimated(30), printedArea: '30,79 m²' }),
      room({ id: 'room-3', points: square(0.1, 0.6, 0.2), measurement: estimated(12), printedArea: '12,31 m²' }),
    ])
    const sheet = await planWithRooms()
    await rest(sheet, 0.25, 0.25, '1.01 Küche · ≈ 20.00 m²')
    expect(screen.queryByTestId('plan-rooms-scale-line')).toBeNull()

    await open(sheet, 0.25, 0.25)
    const line = screen.getByTestId('plan-rooms-scale-line')
    const button = within(line).getByTestId('scale-button')
    expect(button).toHaveTextContent('Check the scale')
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    const popover = await screen.findByTestId('scale-popover')
    expect(within(popover).getByTestId('scale-suggestion')).toHaveTextContent('Title block 1:100 · room stamps fit 1:101.3')
    expect(within(popover).getByRole('button', { name: 'Set scale' })).toBeInTheDocument()
  })

  it('opens the card as a sheet inside the view at 280 px, never across the window', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms(true)
    await open(sheet, 0.25, 0.25)

    const card = screen.getByTestId('plan-room-sheet')
    expect(screen.getByTestId('view')).toContainElement(card)
    expect(card.className).toMatch(/\babsolute\b/)
    expect(card.className).toMatch(/\binset-x-0\b/)
    expect(card.className).not.toMatch(/\bfixed\b/)
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
    expect(within(card).getByRole('button', { name: 'All rooms' })).toBeInTheDocument()
    expect(screen.getAllByTestId('plan-room-corner')).toHaveLength(4)
  })
})
