import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, renderHook, screen, waitFor, within } from '@/test-utils'
import {
  BATH,
  failedPage,
  KITCHEN,
  LIVING,
  measurement,
  on,
  open,
  planWithRooms,
  read,
  room,
  serve,
  square,
} from './plan-rooms.fixtures'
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

beforeEach(() => {
  capture.mockReset()
  download.mockClear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

async function details(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'open details' }))
  return screen.findByTestId('details')
}

function gate(): { held: Promise<void>; open: () => void } {
  const opener: { open?: () => void } = {}
  const held = new Promise<void>((resolve) => {
    opener.open = () => resolve()
  })
  return { held, open: () => opener.open?.() }
}

describe('„All rooms“', () => {
  it('aims at the card’s room only once the load its own press started has answered, not an earlier one', async () => {
    const fromDetails = gate()
    const fromCard = gate()
    serve([KITCHEN], { tableGates: [fromDetails.held, fromCard.held] })
    const { result } = renderHook(() =>
      usePlanRooms({
        documentId: 'doc-1',
        enabled: true,
        review: { tool: 'select', draft: null, selectedId: null, select: () => {}, setDraft: () => {} },
        calibrations: [],
        me: 'user_me',
        narrow: false,
        details: () => {},
        planFocus: null,
      })
    )
    act(() => result.current.openTable('details'))
    act(() => result.current.openTable('card'))
    expect(result.current.table.aim).toMatchObject({ loaded: false })

    fromDetails.open()
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(result.current.table.loading).toBe(true)
    expect(result.current.table.aim).toMatchObject({ loaded: false })

    fromCard.open()
    await waitFor(() => expect(result.current.table.aim).toMatchObject({ loaded: true }))
    expect(result.current.table.loading).toBe(false)
  })

  it('opens from the card as the table in Details, with its total, how the stamps fit, and the Excel export', async () => {
    const sent = serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    fireEvent.click(screen.getByRole('button', { name: 'All rooms' }))

    const panel = await screen.findByTestId('details')
    expect(within(panel).getByTestId('rooms-details-summary')).toHaveTextContent(
      '3 rooms · 61.70 m²'
    )
    const table = await within(panel).findByTestId('rooms-table')
    expect(within(table).getAllByTestId('rooms-table-row')).toHaveLength(3)
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent(/^Total\s*61\.70 m²$/)
    expect(within(table).getByTestId('rooms-table-stamps-fit')).toHaveTextContent(
      'Fits 2 of 2 room stamps'
    )
    expect(sent.some((call) => call.url === '/api/documents/doc-1/rooms?limit=20')).toBe(true)

    const excel = within(table).getByRole('button', { name: 'As Excel' })
    fireEvent.click(excel)
    expect(download).toHaveBeenCalledWith('/api/documents/doc-1/rooms/export', 'rooms.xlsx')
    await waitFor(() => expect(excel).toBeEnabled())
  })

  it('brings the total up to date once a corner is dragged', async () => {
    serve([KITCHEN, LIVING, BATH], { correctedArea: 26.11 })
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    const panel = await details()
    const summary = within(panel).getByTestId('rooms-details-summary')
    expect(summary).toHaveTextContent('3 rooms · 61.70 m²')

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })
    fireEvent.pointerUp(corner, on(0.05, 0.1))

    await waitFor(() => expect(summary).toHaveTextContent('3 rooms · 63.71 m²'))
  })

  it('names a page whose reading failed in Details, and „Read again“ reads it at once', async () => {
    const sent = serve([KITCHEN], { onOpen: [failedPage(30 * 60_000)] })
    await planWithRooms()
    const panel = await details()
    const line = await within(panel).findByTestId('rooms-details-failed', {}, { timeout: 3000 })
    expect(line).toHaveTextContent('Page 1 · The rooms of this page could not be read.')
    expect(sent.filter((call) => call.url.endsWith('/rooms/read'))).toEqual([])

    fireEvent.click(within(line).getByRole('button', { name: 'Read again' }))
    await waitFor(() => expect(within(panel).getByTestId('rooms-details-summary')).toHaveTextContent('1 room'))
    expect(within(panel).queryByTestId('rooms-details-failed')).toBeNull()
    expect(sent.filter((call) => call.url.endsWith('/rooms/read')).map((call) => call.body)).toEqual([
      { page: 1, trigger: 'retry' },
    ])
  })

  it('offers „Read again“ for a failed page that still shows the rooms of an earlier scale, and asks nothing before', async () => {
    const stuck = failedPage(null, { stale: true, rooms: read([LIVING]).rooms })
    const sent = serve([KITCHEN], { onOpen: [stuck] })
    await planWithRooms()
    const panel = await details()
    const line = await within(panel).findByTestId('rooms-details-failed', {}, { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(sent.filter((call) => call.url.endsWith('/rooms/read'))).toEqual([])

    fireEvent.click(within(line).getByRole('button', { name: 'Read again' }))
    await waitFor(() => expect(within(panel).queryByTestId('rooms-details-failed')).toBeNull())
    expect(sent.filter((call) => call.url.endsWith('/rooms/read')).map((call) => call.body)).toEqual([{ page: 1, trigger: 'retry' }])
  })

  it('holds „Read again“ while the page is being read on its own', async () => {
    let finish: (value?: unknown) => void = () => {}
    serve([KITCHEN], { onOpen: [failedPage(-60_000)], readHeld: new Promise((resolve) => (finish = resolve)) })
    await planWithRooms()
    const panel = await details()
    const retry = await within(panel).findByRole('button', { name: 'Reading …' }, { timeout: 3000 })
    expect(retry).toBeDisabled()

    finish()
    await waitFor(() => expect(within(panel).queryByTestId('rooms-details-failed')).toBeNull())
  })

  it('opens the same table from its row in Details', async () => {
    serve([KITCHEN, LIVING, BATH])
    await planWithRooms()
    const panel = await details()
    fireEvent.click(
      await within(panel).findByRole('button', { name: 'All rooms' }, { timeout: 3000 })
    )
    expect(await within(panel).findByTestId('rooms-table')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'As Excel' })).toBeInTheDocument()
  })

  it('shows a row’s room on the plan, says so every time, and gives the focus back to the row when the card closes', async () => {
    serve([KITCHEN, LIVING, BATH])
    await planWithRooms()
    const panel = await details()
    fireEvent.click(
      await within(panel).findByRole('button', { name: 'All rooms' }, { timeout: 3000 })
    )
    const table = await within(panel).findByTestId('rooms-table')
    const row = within(table).getAllByTestId('rooms-table-row')[1]

    row.focus()
    fireEvent.click(row)
    fireEvent.click(row)
    const card = screen.getByTestId('plan-room-card')
    expect(card).toHaveTextContent('1.02 Wohnen')
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(capture.mock.calls.filter(([event]) => event === 'document_room_opened')).toEqual([
      ['document_room_opened', { from: 'details', document_id: 'doc-1', page: 1 }],
      ['document_room_opened', { from: 'details', document_id: 'doc-1', page: 1 }],
    ])

    fireEvent.click(within(card).getByRole('button', { name: 'Close' }))
    expect(document.activeElement).toBe(row)
  })

  it('counts every page read, though only the page in view was loaded, and names the pages its rows come from', async () => {
    serve([KITCHEN, LIVING, BATH], {
      totals: {
        pages: 3,
        rooms: 9,
        sum: 180.5,
        measured: 6,
        outdoorSum: 12,
        outdoorRooms: 1,
        withoutArea: 2,
        stamps: 5,
        stampsFit: 4,
      },
      nextCursor: '1',
    })
    await planWithRooms()
    const panel = await details()
    expect(
      await within(panel).findByTestId('rooms-details-summary', {}, { timeout: 3000 })
    ).toHaveTextContent('9 rooms · 180.50 m²')

    fireEvent.click(within(panel).getByRole('button', { name: 'All rooms' }))
    const table = await within(panel).findByTestId('rooms-table')
    await waitFor(() =>
      expect(within(table).getByTestId('rooms-table-covers')).toHaveTextContent(
        'Rows from 1 of 3 pages read'
      )
    )
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent('180.50 m²')
    expect(within(table).getByTestId('rooms-table-without-area')).toHaveTextContent(
      '+ 2 rooms without area'
    )
    expect(within(table).getByTestId('rooms-table-stamps-fit')).toHaveTextContent(
      'Fits 4 of 5 room stamps'
    )
    expect(within(table).getByRole('button', { name: 'Load more pages' })).toBeInTheDocument()
  })

  it('keeps outdoor areas apart, and out of the rooms without area', async () => {
    serve([
      KITCHEN,
      room({ id: 'room-2', name: 'Balkon', use: 'balcony', measurement: null, printedArea: null }),
      room({ id: 'room-3', name: 'Abstellraum', measurement: null, printedArea: null }),
    ])
    await planWithRooms()
    const panel = await details()
    fireEvent.click(
      await within(panel).findByRole('button', { name: 'All rooms' }, { timeout: 3000 })
    )
    const table = await within(panel).findByTestId('rooms-table')
    expect(within(table).getByTestId('rooms-table-without-area')).toHaveTextContent(
      '+ 1 room without area'
    )
    expect(
      within(within(table).getByTestId('rooms-table-outdoor')).getAllByTestId('rooms-table-row')
    ).toHaveLength(1)
  })
})

const withoutArea = (id: string, name: string, scaleState: 'uncalibrated' | 'estimated', at: number) =>
  room({
    id,
    label: null,
    name,
    points: square(at, 0.6, 0.2),
    labelAt: [at + 0.1, 0.7],
    stamp: [name],
    printedArea: null,
    measurement: null,
    noNumber: {
      code: scaleState === 'uncalibrated' ? 'uncalibrated' : 'two_regions',
      reason: 'No area',
      remedy: 'Set the scale',
      scaleState,
      candidates: [],
    },
  })

const BALCONY = room({
  id: 'room-4',
  label: null,
  name: 'Balkon',
  use: 'balcony',
  points: square(0.7, 0.6, 0.2),
  labelAt: [0.8, 0.7],
  stamp: ['Balkon'],
  printedArea: null,
  measurement: measurement(5.2),
})

async function roomsTable(): Promise<{ panel: HTMLElement; summary: HTMLElement; table: HTMLElement }> {
  await planWithRooms()
  const panel = await details()
  const summary = await within(panel).findByTestId('rooms-details-summary', {}, { timeout: 3000 })
  await waitFor(() => expect(within(panel).getByRole('button', { name: 'All rooms' })).toBeInTheDocument())
  fireEvent.click(within(panel).getByRole('button', { name: 'All rooms' }))
  return { panel, summary, table: await within(panel).findByTestId('rooms-table') }
}

describe('the sum of the rooms', () => {
  it('is not shown where no room has an area: Details and the table say the rooms are without one, with no „≈ 0.00 m²“', async () => {
    serve([withoutArea('room-1', 'Gang', 'uncalibrated', 0.1), withoutArea('room-2', 'Lager', 'uncalibrated', 0.5)])
    await planWithRooms()
    const panel = await details()
    const summary = await within(panel).findByTestId('rooms-details-summary', {}, { timeout: 3000 })
    await waitFor(() => expect(summary).toHaveTextContent(/^2 rooms without area$/))

    fireEvent.click(within(panel).getByRole('button', { name: 'All rooms' }))
    const table = await within(panel).findByTestId('rooms-table')
    expect(within(table).queryByTestId('rooms-table-sum')).toBeNull()
    expect(within(table).queryByTestId('rooms-table-without-area')).toBeNull()
    expect(within(table).getByTestId('rooms-table-no-sum')).toHaveTextContent(/^2 rooms without area$/)
    expect(panel).not.toHaveTextContent('≈')
    expect(panel).not.toHaveTextContent('0.00 m²')
  })

  it('says how many rooms it adds when one is left out, with no „≈“ where the areas it adds are not in doubt', async () => {
    serve([KITCHEN, withoutArea('room-2', 'Abstellraum', 'estimated', 0.5)])
    await planWithRooms()
    const panel = await details()
    const summary = await within(panel).findByTestId('rooms-details-summary', {}, { timeout: 3000 })
    await waitFor(() => expect(summary).toHaveTextContent(/^2 rooms · 24\.10 m² from 1 room$/))

    fireEvent.click(within(panel).getByRole('button', { name: 'All rooms' }))
    const table = await within(panel).findByTestId('rooms-table')
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent(/^Total of 1 room\s*24\.10 m²$/)
    expect(within(table).getByTestId('rooms-table-without-area')).toHaveTextContent('+ 1 room without area')
  })

  it('stays the plain „Total“ beside a balcony: an outdoor area is no room left out', async () => {
    serve([KITCHEN, BALCONY])
    const { panel, summary, table } = await roomsTable()

    expect(summary).toHaveTextContent(/^2 rooms · 24\.10 m²$/)
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent(/^Total\s*24\.10 m²$/)
    expect(within(table).queryByTestId('rooms-table-without-area')).toBeNull()
    expect(within(within(table).getByTestId('rooms-table-outdoor')).getAllByTestId('rooms-table-row')).toHaveLength(1)
    expect(table).toHaveTextContent('5.20 m² · not in the total')
    expect(panel).not.toHaveTextContent(/ from \d/)
  })

  it('counts the same rooms without area in Details and the table beside an unscaled balcony, and shows no outdoor 0.00 m²', async () => {
    serve([
      withoutArea('room-1', 'Gang', 'uncalibrated', 0.1),
      withoutArea('room-2', 'Lager', 'uncalibrated', 0.4),
      { ...withoutArea('room-3', 'Balkon', 'uncalibrated', 0.7), use: 'balcony' },
    ])
    const { panel, summary, table } = await roomsTable()

    expect(summary).toHaveTextContent(/^2 rooms without area$/)
    expect(within(table).getByTestId('rooms-table-no-sum')).toHaveTextContent(/^2 rooms without area$/)
    expect(within(within(table).getByTestId('rooms-table-outdoor')).getAllByTestId('rooms-table-row')).toHaveLength(1)
    expect(table).not.toHaveTextContent('not in the total')
    expect(panel).not.toHaveTextContent('0.00 m²')
    expect(panel).not.toHaveTextContent('≈')
  })

  it('counts the rooms of a page whose scale changed in neither the sum nor „without area“', async () => {
    serve([KITCHEN, LIVING], { onOpen: [{ ...read([KITCHEN, LIVING]), stale: true }], readHeld: new Promise(() => {}) })
    await planWithRooms()
    const panel = await details()
    const summary = await within(panel).findByTestId('rooms-details-summary', {}, { timeout: 3000 })

    await waitFor(() => expect(summary).toHaveTextContent(/^2 rooms$/))
    expect(panel).not.toHaveTextContent('without area')
    expect(panel).not.toHaveTextContent('m²')
  })

  it('names how many rooms it adds when a page whose scale changed is left out, in Details and in the table alike', async () => {
    serve([KITCHEN, LIVING], {
      onOpen: [read([KITCHEN, LIVING]), { ...read([{ ...BATH, page: 2 }], 2), stale: true }],
      readHeld: new Promise(() => {}),
    })
    const { summary, table } = await roomsTable()

    expect(summary).toHaveTextContent(/^3 rooms · 55\.50 m² from 2 rooms$/)
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent(/^Total of 2 rooms\s*55\.50 m²$/)
    expect(within(table).queryByTestId('rooms-table-without-area')).toBeNull()
  })

  it('puts „≈“ before the sum when an area it adds was measured at a scale in doubt', async () => {
    serve([room({ printedArea: null, measurement: measurement(24.104, { scaleState: 'estimated' }) })])
    const { summary, table } = await roomsTable()

    expect(summary).toHaveTextContent(/^1 room · ≈ 24\.10 m²$/)
    expect(within(table).getByTestId('rooms-table-sum')).toHaveTextContent(/^Total\s*≈ 24\.10 m²$/)
  })
})
