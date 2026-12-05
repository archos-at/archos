import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@/test-utils'
import type { DetectedRoom, TapeMeasurement, TapeRooms } from '@/lib/drawing-tape/wire'
import type { DetectedRooms } from '../../../hooks/use-detected-rooms'
import { roomName, roomsCsv, roomsTotal } from '../../../lib/detected-rooms'
import { DetectedRoomsPanel } from './detected-rooms-panel'

const measurement = (value: number, agrees: boolean | null = null): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.25,
  high: value + 0.25,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  printedCheck: agrees === null ? null : { text: '12,00 m2', agrees },
  perimeter: 14,
  verdict: null,
  reasons: [],
  points: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.2]],
  room: [],
})

const room = (stamp: string[], reading: TapeMeasurement | undefined, printedArea: string | null = null): DetectedRoom => ({
  points: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.2], [0.1, 0.2]],
  labelAt: [0.15, 0.15],
  stamp,
  printedArea,
  stampsInside: stamp.length ? 1 : 0,
  ...(reading
    ? { measurement: reading }
    : { noNumber: { code: 'uncalibrated', reason: 'no scale', remedy: 'set one', scaleState: 'uncalibrated', candidates: [] } }),
})

const FOUND: TapeRooms = {
  rooms: [
    room(['0.01', 'Living'], measurement(12, true), '12,00 m2'),
    room(['0.02', 'Kitchen'], measurement(20.4, false), '20,00 m2'),
    room([], measurement(17.15)),
  ],
  scales: [{ ratio: 100, basis: "a person's calibration" }],
  capped: false,
}

const rooms = (overrides: Partial<DetectedRooms> = {}): DetectedRooms => ({
  available: true,
  canKeep: true,
  phase: 'found',
  page: 1,
  found: FOUND,
  refusal: null,
  selected: null,
  select: vi.fn(),
  wanted: false,
  listed: true,
  request: vi.fn(),
  hide: vi.fn(),
  detect: vi.fn(),
  clear: vi.fn(),
  keeping: false,
  keep: vi.fn(async () => ({ kept: 3, annotationIds: ['a', 'b', 'c'], skipped: [] })),
  ...overrides,
})

describe('the detected rooms of a page', () => {
  it('lists every room with its area, printed area and whether they agree, and the total', () => {
    render(<DetectedRoomsPanel rooms={rooms()} />)

    const rows = screen.getAllByTestId('detected-room-row')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('0.01 Living')
    expect(rows[0]).toHaveTextContent('12,00 m2')
    expect(within(rows[0]).getByText('agrees')).toBeInTheDocument()
    expect(within(rows[1]).getByText('differs')).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent('Room 3')
    expect(screen.getByTestId('detected-rooms-total')).toHaveTextContent('Total, 3 rooms')
  })

  it('flies to a room from its row, by click and by keyboard', async () => {
    const user = userEvent.setup()
    const state = rooms()
    const onShow = vi.fn()
    render(<DetectedRoomsPanel rooms={state} onShow={onShow} />)

    await user.click(screen.getAllByTestId('detected-room-show')[1])
    expect(state.select).toHaveBeenCalledWith(1)
    expect(onShow).toHaveBeenCalledWith(1, FOUND.rooms[1])

    await user.keyboard('{ArrowDown}{Enter}')
    expect(onShow).toHaveBeenLastCalledWith(1, FOUND.rooms[2])
    expect(screen.getAllByTestId('detected-room-show')[2]).toHaveFocus()
  })

  it('keeps every measured room in one request, each with its name', async () => {
    const user = userEvent.setup()
    const state = rooms()
    render(<DetectedRoomsPanel rooms={state} />)

    await user.click(screen.getByTestId('detected-rooms-keep'))

    expect(state.keep).toHaveBeenCalledTimes(1)
    expect(state.keep).toHaveBeenCalledWith([
      { index: 0, body: '0.01 Living' },
      { index: 1, body: '0.02 Kitchen' },
      { index: 2, body: 'Room 3' },
    ])
  })

  it('keeps its keep press focusable while it works, and sends no second keep', async () => {
    const user = userEvent.setup()
    const state = rooms({ keeping: true })
    render(<DetectedRoomsPanel rooms={state} />)
    const press = screen.getByTestId('detected-rooms-keep')

    await user.click(press)

    expect(press).toBeEnabled()
    expect(press).toHaveAttribute('aria-disabled', 'true')
    expect(press).toHaveAttribute('aria-busy', 'true')
    expect(state.keep).not.toHaveBeenCalled()
  })

  it('outlines rooms without a scale and offers to set one instead of a number', async () => {
    const user = userEvent.setup()
    const onSetScale = vi.fn()
    const unscaled = { ...FOUND, rooms: [room(['Living'], undefined, '12,00 m2')] }
    render(<DetectedRoomsPanel rooms={rooms({ found: unscaled })} onSetScale={onSetScale} />)

    expect(screen.getByTestId('detected-rooms-no-scale')).toBeInTheDocument()
    expect(screen.getByTestId('detected-room-row')).toHaveTextContent('no area')
    expect(screen.getByTestId('detected-rooms-keep')).toBeDisabled()
    await user.click(screen.getByTestId('detected-rooms-set-scale'))
    expect(onSetScale).toHaveBeenCalledWith(1)
  })

  it.each([
    ['detecting', 'detected-rooms-detecting'],
    ['failed', 'detected-rooms-failed'],
    ['refused', 'detected-rooms-refused'],
  ] as const)('says when it is %s', (phase, testId) => {
    render(<DetectedRoomsPanel rooms={rooms({ phase, found: null })} />)

    expect(screen.getByTestId(testId)).toBeInTheDocument()
  })

  it('says so when a page holds no closed room', () => {
    render(<DetectedRoomsPanel rooms={rooms({ found: { ...FOUND, rooms: [] } })} />)

    expect(screen.getByTestId('detected-rooms-empty')).toHaveTextContent('No closed rooms were found on this page.')
  })
})

describe('the room list as numbers', () => {
  it('sums the measured rooms with their intervals and says which are estimated', () => {
    const total = roomsTotal({ ...FOUND, rooms: [...FOUND.rooms, room([], undefined)] })

    expect(total.reading).toEqual({ value: 49.55, low: 48.8, high: 50.3, unit: 'm2' })
    expect(total.measured).toBe(3)
    expect(total.unmeasured).toBe(1)
    expect(total.estimated).toBe(false)
  })

  it('writes a CSV a spreadsheet opens, quoting what needs it', () => {
    const copy = {
      head: { room: 'Room', use: 'Use', area: 'Area', low: 'From', high: 'To', basis: 'Basis', printed: 'Printed', agrees: 'Agrees' },
      yes: 'yes',
      no: 'no',
      measuredConfirmed: 'confirmed',
      measuredEstimated: 'estimated',
      notMeasured: 'not measured',
    }

    const csv = roomsCsv(FOUND, ['0.01 Living', 'Kitchen, north', 'Room 3'], copy)

    const lines = csv.replace('\uFEFF', '').trim().split('\r\n')
    expect(lines[0]).toBe('Room,Use,Area,From,To,Basis,Printed,Agrees')
    expect(lines[1]).toBe('0.01 Living,,12.000,11.750,12.250,confirmed,"12,00 m2",yes')
    expect(lines[2]).toBe('"Kitchen, north",,20.400,20.150,20.650,confirmed,"20,00 m2",no')
    expect(lines[3]).toBe('Room 3,,17.150,16.900,17.400,confirmed,,')
  })

  it('quotes a carriage return and keeps a stamp that starts like a formula as text, its numbers numeric', () => {
    const copy = {
      head: { room: 'Room', use: 'Use', area: 'Area', low: 'From', high: 'To', basis: 'Basis', printed: 'Printed', agrees: 'Agrees' },
      yes: 'yes',
      no: 'no',
      measuredConfirmed: 'confirmed',
      measuredEstimated: 'estimated',
      notMeasured: 'not measured',
    }
    const stamped = { ...FOUND, rooms: [{ ...FOUND.rooms[0], printedArea: '=1+1' }, FOUND.rooms[1], FOUND.rooms[2]] }

    const csv = roomsCsv(stamped, ['Office\rNorth', '@SUM(A1)', '-2'], copy)

    const body = csv.replace('\uFEFF', '')
    expect(body).toContain('"Office\rNorth",,12.000,11.750,12.250,confirmed,\'=1+1,yes\r\n')
    expect(body).toContain("\r\n'@SUM(A1),,20.400,")
    expect(body).toContain("\r\n'-2,,17.150,16.900,17.400,")
  })
})

describe('what each space was read as', () => {
  const read = (base: DetectedRoom, use: NonNullable<DetectedRoom['reading']>['use'], isRoom = 0.9, several = 0.1): DetectedRoom => ({
    ...base,
    reading: { use, sure: 0.8, room: isRoom, several },
  })
  const READ: TapeRooms = {
    ...FOUND,
    rooms: [
      read(FOUND.rooms[0], 'living'),
      read(FOUND.rooms[1], 'kitchen', 0.9, 0.8),
      read(FOUND.rooms[2], 'shaft', 0.1),
    ],
  }

  it('leaves a space that is probably not a room out of the total and says so', () => {
    const total = roomsTotal(READ)

    expect(total.measured).toBe(2)
    expect(total.notRooms).toBe(1)
    expect(total.reading?.value).toBeCloseTo(32.4)
  })

  it('names an unlabelled room by what it was read as', () => {
    const named = roomName(read(room([], measurement(9)), 'bathroom'), 3, (n) => `Room ${n}`, (use, n) => `${use} ${n}`)

    expect(named).toBe('bathroom 4')
    expect(roomName(room(['1.01', 'Bath'], measurement(9)), 0, (n) => `Room ${n}`, (use, n) => `${use} ${n}`)).toBe('1.01 Bath')
  })

  it('shows the use, warns of a missing wall and keeps only the rooms', async () => {
    const keep = vi.fn(async () => ({ kept: 2, annotationIds: ["a", "b"], skipped: [] }))
    render(<DetectedRoomsPanel rooms={rooms({ found: READ, keep })} />)

    const uses = screen.getAllByTestId('detected-room-use')
    expect(uses).toHaveLength(3)
    expect(uses[1]).toHaveTextContent(/two rooms/i)
    expect(uses[2]).toHaveTextContent(/not a room/i)
    await userEvent.click(screen.getByTestId('detected-rooms-keep'))
    expect(keep).toHaveBeenCalledWith([
      { index: 0, body: '0.01 Living' },
      { index: 1, body: '0.02 Kitchen' },
    ])
  })
})
