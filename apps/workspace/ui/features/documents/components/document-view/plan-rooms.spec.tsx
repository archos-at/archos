import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { act, fireEvent, renderHook, screen, waitFor, within } from '@/test-utils'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import {
  BATH,
  BOX,
  KITCHEN,
  LIVING,
  measurement,
  on,
  open,
  planWithRooms,
  rest,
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
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))

const CORNERS = '0.1,0.1 0.4,0.1 0.4,0.4 0.1,0.4'

function coarse(): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList
  )
}

beforeEach(() => {
  capture.mockReset()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('the rooms of a plan', () => {
  it('reads the rooms once the page stays in view', async () => {
    const sent = serve([KITCHEN, LIVING, BATH], { readOnOpen: true })
    const sheet = await planWithRooms()
    expect(sent.filter((call) => call.url.includes('/rooms'))).toEqual([])
    await rest(sheet, 0.25, 0.25, '1.01 Küche · 24.10 m²')

    expect(sent.filter((call) => call.url.endsWith('/rooms/read'))).toEqual([
      {
        method: 'POST',
        url: '/api/documents/doc-1/rooms/read',
        body: { page: 1, trigger: 'opened' },
      },
    ])
  })

  it('reads only the page that stays in view, not each page scrolled past', async () => {
    const sent = serve([KITCHEN])
    const { result } = renderHook(() =>
      usePlanRooms({
        documentId: 'doc-1',
        enabled: true,
        review: {
          tool: 'select',
          draft: null,
          selectedId: null,
          select: () => {},
          setDraft: () => {},
        },
        calibrations: [],
        me: 'user_me',
        narrow: false,
        details: () => {},
        planFocus: null,
      })
    )
    act(() => {
      result.current.see(1)
      result.current.see(2)
      result.current.see(3)
    })
    await waitFor(() => expect(sent.some((call) => call.url.endsWith('/rooms/read'))).toBe(true))
    expect(
      sent.filter((call) => call.url.includes('/rooms')).map((call) => `${call.method} ${call.url}`)
    ).toEqual(['GET /api/documents/doc-1/rooms?page=3', 'POST /api/documents/doc-1/rooms/read'])
  })

  it('lays an offered frame down when a room’s card opens', () => {
    serve([KITCHEN])
    const dropFrame = vi.fn()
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
        dropFrame,
      })
    )
    act(() => result.current.select(KITCHEN))
    expect(dropFrame).toHaveBeenCalledTimes(1)
  })

  it('shows a room’s name and area while the pointer rests on it, the smallest room under the pointer, and not while a button is held', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await rest(sheet, 0.25, 0.25, '1.01 Küche · 24.10 m²')
    await rest(sheet, 0.7, 0.3, '1.02 Wohnen · 31.40 m²')
    expect(screen.queryByTestId('plan-room-card')).toBeNull()

    fireEvent.pointerMove(sheet, { ...on(0.25, 0.25), buttons: 1 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.getByTestId('plan-room-rest')).toHaveTextContent('1.02 Wohnen')
  })

  it('opens the room’s card and its corners on a click, says where it opened, and gives the focus back to the plan on „Close“', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)

    const area = within(card).getByTestId('plan-room-area')
    expect(area).toHaveTextContent('24.10 m²')
    expect(area).toHaveClass('text-section')
    expect(within(card).getByRole('heading')).toHaveTextContent('1.01 Küche')
    expect(area.compareDocumentPosition(within(card).getByRole('heading')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const name of ['How measured', 'All rooms']) {
      expect(within(card).getByRole('button', { name }).querySelector('svg')).not.toBeNull()
    }
    expect(screen.getAllByRole('button', { name: /^Corner \d of 1\.01 Küche$/ })).toHaveLength(4)
    expect(capture).toHaveBeenCalledWith('document_room_opened', { from: 'plan', document_id: 'doc-1', page: 1 })

    fireEvent.click(within(card).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
    expect(document.activeElement).toBe(screen.getByTestId('pdf-scroll'))
  })

  it('opens the card on a tap, and shows nothing at rest under a finger', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await rest(sheet, 0.7, 0.3, '1.02 Wohnen')
    fireEvent.pointerLeave(sheet)
    expect(screen.queryByTestId('plan-room-rest')).toBeNull()

    fireEvent.pointerMove(sheet, on(0.25, 0.25, 'touch'))
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    expect(screen.queryByTestId('plan-room-rest')).toBeNull()

    const card = await open(sheet, 0.25, 0.25, 'touch')
    expect(within(card).getByRole('heading')).toHaveTextContent('1.01 Küche')
    expect(within(card).getByTestId('plan-room-area')).toHaveTextContent('24.10 m²')
  })

  it('sends a dragged corner as the room’s correction, and „Undo“ reverts it', async () => {
    const sent = serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), pointerId: 2, buttons: 1 })
    fireEvent.pointerMove(corner, on(0.05, 0.1))
    expect(screen.getByTestId('plan-room-live-area')).toHaveTextContent('24.10 m²')
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })
    expect(screen.getByTestId('plan-room-live-area')).toHaveTextContent('26.11 m²')
    expect(screen.queryByTestId('plan-room-loupe')).toBeNull()
    fireEvent.pointerUp(corner, on(0.05, 0.1))

    const card = screen.getByTestId('plan-room-card')
    expect(await within(card).findByText('Corrected by you')).toBeInTheDocument()
    expect(sent.find((call) => call.method === 'PATCH')).toEqual({
      method: 'PATCH',
      url: '/api/documents/doc-1/rooms/room-1',
      body: { points: [[0.05, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]], expectedRevision: 1 },
    })

    const undo = within(card).getByRole('button', { name: 'Undo' })
    expect(within(card).getByTestId('plan-room-corrected')).toContainElement(undo)
    expect(undo.className).not.toMatch(/underline/)
    fireEvent.click(undo)
    await waitFor(() => expect(within(card).queryByText('Corrected by you')).toBeNull())
    expect(sent.find((call) => call.url.endsWith('/revert'))).toEqual({
      method: 'POST',
      url: '/api/documents/doc-1/rooms/room-1/corrections/cor-1/revert',
      body: { expectedRevision: 2 },
    })
    expect(screen.getByTestId('plan-room-selected')).toHaveAttribute('data-points', CORNERS)
  })

  it('shows the live area above the loupe while a finger drags a corner, not under it', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25, 'touch')

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1, 'touch'))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1, 'touch'), buttons: 1 })

    const loupe = screen.getByTestId('plan-room-loupe')
    const label = screen.getByTestId('plan-room-live-area')
    expect(label).toHaveTextContent('26.11 m²')
    expect(loupe.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(label).toHaveClass('-translate-y-full')
    expect(parseFloat(label.style.marginTop)).toBeLessThan(parseFloat(loupe.style.marginTop))

    fireEvent.pointerUp(corner, on(0.05, 0.1, 'touch'))
    expect(screen.queryByTestId('plan-room-loupe')).toBeNull()
    expect(screen.queryByTestId('plan-room-live-area')).toBeNull()
  })

  it('shows the loupe with a crosshair on the corner under a coarse pointer, though the press arrives as a mouse’s', async () => {
    coarse()
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })

    const loupe = screen.getByTestId('plan-room-loupe')
    expect(within(loupe).getByTestId('plan-room-loupe-cross')).toBeInTheDocument()
    expect(loupe.style).toMatchObject({ left: '5%', top: '10%' })
    expect(loupe).toHaveClass('motion-reduce:animate-none')
    expect(screen.getByTestId('plan-room-live-area')).toHaveClass('-translate-y-full')
  })

  it('shows the narrow view’s card the area the plan shows while a corner moves, and the moved area once it drops', async () => {
    serve([KITCHEN, LIVING, BATH], { correctedArea: 26.11 })
    const sheet = await planWithRooms({ narrow: true })
    await open(sheet, 0.25, 0.25)
    const card = screen.getByTestId('plan-room-sheet')
    const area = () => within(card).getByTestId('plan-room-area')
    const [corner] = screen.getAllByTestId('plan-room-corner')

    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })
    expect(area()).toHaveTextContent('≈ 26.11 m²')
    expect(area().textContent).toBe(screen.getByTestId('plan-room-live-area').textContent)
    expect(area()).toHaveAttribute('data-moving', 'true')
    expect(area()).toHaveClass('text-muted-foreground')
    expect(within(card).getByTestId('plan-room-stamp')).toHaveTextContent('Stamp 24,10 m² · differs')

    fireEvent.pointerCancel(corner, on(0.05, 0.1))
    expect(area()).toHaveTextContent(/^24\.10 m²$/)
    expect(area()).not.toHaveAttribute('data-moving')
    expect(within(card).queryByTestId('plan-room-stamp')).toBeNull()

    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })
    fireEvent.pointerUp(corner, on(0.05, 0.1))
    expect(area()).toHaveTextContent(/^26\.11 m²$/)
    expect(area()).not.toHaveAttribute('data-moving')
    expect(await within(card).findByText('Corrected by you')).toBeInTheDocument()
    expect(area()).toHaveTextContent(/^26\.11 m²$/)
  })

  it('opens „How measured“ under its trigger, which says it is open and turns its chevron', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    const trigger = within(card).getByRole('button', { name: 'How measured' })
    const chevron = within(trigger).getByTestId('plan-room-how-measured-chevron')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(chevron).not.toHaveClass('rotate-180')
    expect(within(card).queryByTestId('plan-room-measured')).toBeNull()

    fireEvent.click(trigger)
    const lines = within(card).getByTestId('plan-room-measured')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(trigger).toHaveAttribute('aria-controls', lines.id)
    expect(chevron).toHaveClass('rotate-180')
    expect(trigger.compareDocumentPosition(lines) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(lines).toHaveTextContent('Between 23.85 m² and 24.35 m²')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(within(card).queryByTestId('plan-room-measured')).toBeNull()
  })

  it('moves a corner by the arrow keys, saves it on Enter, and drops it on Escape or when the focus leaves', async () => {
    const restore = installLayoutObservers({ frameWidth: BOX, frameHeight: BOX })
    try {
      const sent = serve([KITCHEN, LIVING, BATH])
      const sheet = await planWithRooms()
      await open(sheet, 0.25, 0.25)
      const corner = () => screen.getAllByTestId('plan-room-corner')[0]
      const outline = () => screen.getByTestId('plan-room-selected')

      fireEvent.keyDown(corner(), { key: 'ArrowDown' })
      expect(outline()).toHaveAttribute('data-points', '0.1,0.101 0.4,0.1 0.4,0.4 0.1,0.4')
      expect(screen.queryByTestId('plan-room-card')).toBeNull()
      fireEvent.keyDown(corner(), { key: 'Escape' })
      expect(outline()).toHaveAttribute('data-points', CORNERS)
      expect(screen.getByTestId('plan-room-card')).toBeInTheDocument()

      fireEvent.keyDown(corner(), { key: 'ArrowLeft', shiftKey: true })
      fireEvent.focusOut(corner())
      expect(outline()).toHaveAttribute('data-points', CORNERS)
      expect(screen.getByTestId('plan-room-card')).toBeInTheDocument()
      expect(sent.filter((call) => call.method === 'PATCH')).toEqual([])

      fireEvent.keyDown(corner(), { key: 'ArrowRight' })
      fireEvent.keyDown(corner(), { key: 'Enter' })
      await waitFor(() => expect(sent.filter((call) => call.method === 'PATCH')).toHaveLength(1))
      expect(sent.find((call) => call.method === 'PATCH')?.body).toEqual({
        points: [
          [0.101, 0.1],
          [0.4, 0.1],
          [0.4, 0.4],
          [0.1, 0.4],
        ],
        expectedRevision: 1,
      })
    } finally {
      restore()
    }
  })

  it('sends a dragged corner against the revision the drag began on, though the room was listed again meanwhile', async () => {
    serve([KITCHEN, LIVING])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    const sent = serve([{ ...KITCHEN, revision: 2 }, LIVING])

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'open details' }))
    fireEvent.click(await within(screen.getByTestId('details')).findByRole('button', { name: 'All rooms' }))
    await waitFor(() => expect(sent.some((call) => call.url.includes('limit='))).toBe(true))
    fireEvent.pointerUp(corner, on(0.05, 0.1))

    await waitFor(() => expect(sent.find((call) => call.method === 'PATCH')?.body).toMatchObject({ expectedRevision: 1 }))
  })

  it('opens the card of a room without an outline at its label', async () => {
    const hall = room({ id: 'room-3', label: '1.03', name: 'Flur', points: [], labelAt: [0.6, 0.7], stamp: [], printedArea: null, measurement: null })
    serve([KITCHEN, hall])
    const sheet = await planWithRooms()
    await rest(sheet, 0.25, 0.25, '1.01 Küche')
    fireEvent.click(screen.getByRole('button', { name: 'open details' }))
    const panel = screen.getByTestId('details')
    fireEvent.click(await within(panel).findByRole('button', { name: 'All rooms' }))
    const table = await within(panel).findByTestId('rooms-table')
    fireEvent.click(within(table).getAllByTestId('rooms-table-row')[1])

    const card = screen.getByTestId('plan-room-card')
    expect(card).toHaveTextContent('1.03 Flur')
    expect(card.style).toMatchObject({ left: '60%', top: '70%' })
  })

  it('draws the room as it is again when somebody changed it meanwhile, and says so', async () => {
    const sent = serve([KITCHEN, LIVING, BATH], { conflict: true })
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)

    const [corner] = screen.getAllByTestId('plan-room-corner')
    fireEvent.pointerDown(corner, on(0.1, 0.1))
    fireEvent.pointerMove(corner, { ...on(0.05, 0.1), buttons: 1 })
    fireEvent.pointerUp(corner, on(0.05, 0.1))

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        'Someone changed this room a moment ago. It now shows as it is.'
      )
    )
    expect(screen.getByTestId('plan-room-selected')).toHaveAttribute('data-points', CORNERS)
    await waitFor(() =>
      expect(
        sent.filter((call) => call.method === 'GET' && call.url.endsWith('/rooms?page=1'))
      ).toHaveLength(2)
    )
  })

  it('offers no corners to a reader who may not correct', async () => {
    serve([KITCHEN], { canCorrect: false })
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    expect(screen.queryByTestId('plan-room-corner')).toBeNull()
  })

  it('leaves the rooms be while a tool is in hand, and taking one closes the card', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)

    fireEvent.click(screen.getByRole('button', { name: 'take Messen' }))
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
    expect(screen.queryByTestId('plan-room-corner')).toBeNull()

    fireEvent.pointerMove(sheet, on(0.7, 0.3))
    fireEvent.pointerDown(sheet, on(0.7, 0.3))
    fireEvent.click(sheet, on(0.7, 0.3))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByTestId('plan-room-rest')).toBeNull()
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
  })

  it('says „differs“ in the text colour, with no status colour, when the printed stamp disagrees, and nothing when it agrees', async () => {
    serve([room({ measurement: measurement(23.5) }), LIVING])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    const stamp = screen.getByTestId('plan-room-stamp')
    expect(stamp).toHaveTextContent('Stamp 24,10 m² · differs')
    expect(stamp.className).toContain('text-foreground')
    expect(stamp.className).not.toMatch(/warning|ochre|destructive/)
    expect(within(stamp).getByText('differs')).toHaveClass('font-semibold')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await open(sheet, 0.7, 0.3)
    expect(screen.queryByTestId('plan-room-stamp')).toBeNull()
  })

  it('says when one outline holds two room stamps', async () => {
    serve([room({ stampsInside: 2 })])
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    expect(within(card).getByTestId('plan-room-stamps-inside')).toHaveTextContent('Two room stamps')
  })

  it('names the corrector another person is, and offers their correction’s „Undo“', async () => {
    const sent = serve([
      room({
        revision: 2,
        correction: {
          id: 'cor-0',
          by: 'user_anna',
          byName: 'Anna Berger',
          at: '2026-12-10T10:00:00.000Z',
          carried: false,
        },
      }),
    ])
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    expect(within(card).getByTestId('plan-room-corrected')).toHaveTextContent(
      'Corrected by Anna Berger'
    )

    fireEvent.click(within(card).getByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(sent.some((call) => call.url.endsWith('/rooms/room-1/corrections/cor-0/revert'))).toBe(
        true
      )
    )
  })

  it('shows a correction to a reader who may not correct, without „Undo“', async () => {
    serve(
      [
        room({
          revision: 2,
          correction: {
            id: 'cor-0',
            by: 'user_anna',
            byName: 'Anna Berger',
            at: '2026-12-10T10:00:00.000Z',
            carried: false,
          },
        }),
      ],
      { canCorrect: false }
    )
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    expect(within(card).getByTestId('plan-room-corrected')).toHaveTextContent(
      'Corrected by Anna Berger'
    )
    expect(within(card).queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('still shows a correction whose corrector the office does not know', async () => {
    serve([
      room({
        revision: 2,
        correction: {
          id: 'cor-0',
          by: 'user_gone',
          byName: null,
          at: '2026-12-10T10:00:00.000Z',
          carried: false,
        },
      }),
    ])
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    expect(within(card).getByTestId('plan-room-corrected')).toHaveTextContent('Corrected')
    expect(within(card).getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })

  it('opens the card on a narrow view as a sheet positioned inside the view, never fixed across the window, with the corners on the plan', async () => {
    serve([KITCHEN, LIVING, BATH])
    const sheet = await planWithRooms({ narrow: true })
    await open(sheet, 0.25, 0.25)

    const card = screen.getByTestId('plan-room-sheet')
    expect(screen.getByTestId('document-view')).toContainElement(card)
    expect(card.className).toMatch(/\babsolute\b/)
    expect(card.className).toMatch(/\binset-x-0\b/)
    expect(card.className).not.toMatch(/\bfixed\b/)
    expect(screen.queryByTestId('plan-room-card')).toBeNull()
    expect(within(card).getByRole('button', { name: 'All rooms' })).toBeInTheDocument()
    expect(screen.getAllByTestId('plan-room-corner')).toHaveLength(4)
  })
})

describe('the scale the room stamps fit', () => {
  const estimated = (value: number) =>
    measurement(value, { scaleState: 'estimated', low: value - 1, high: value + 1 })
  const offByScale = () => [
    room({ measurement: estimated(20), printedArea: '20,52 m²' }),
    room({
      id: 'room-2',
      points: square(0.5, 0.1, 0.4),
      measurement: estimated(30),
      printedArea: '30,79 m²',
    }),
    room({
      id: 'room-3',
      points: square(0.1, 0.6, 0.2),
      measurement: estimated(12),
      printedArea: '12,31 m²',
    }),
  ]

  async function scalePopover(): Promise<HTMLElement> {
    const line = await screen.findByTestId('plan-rooms-scale-line')
    const button = within(line).getByTestId('scale-button')
    expect(button).toHaveTextContent('Check the scale')
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    return screen.findByTestId('scale-popover')
  }

  it('is named inside „Check the scale“ once a room’s area is shown, and the cards leave „differs“ to it', async () => {
    serve(offByScale())
    const sheet = await planWithRooms()
    await rest(sheet, 0.25, 0.25, '1.01 Küche · ≈ 20.00 m²')
    expect(screen.queryByTestId('plan-rooms-scale-line')).toBeNull()

    await open(sheet, 0.25, 0.25)
    expect(screen.queryByTestId('plan-room-stamp')).toBeNull()
    const popover = await scalePopover()
    expect(within(popover).getByTestId('scale-suggestion')).toHaveTextContent(
      'Title block 1:100 · room stamps fit 1:101.3'
    )
  })

  it('still says „differs“ on a room whose stamp the fitted scale does not explain', async () => {
    const outlined = (value: number, perimeter: number) =>
      measurement(value, { scaleState: 'estimated', low: value - 1, high: value + 1, perimeter })
    serve([
      room({ measurement: outlined(20, 18), printedArea: '20,52 m²' }),
      room({
        id: 'room-2',
        points: square(0.5, 0.1, 0.4),
        measurement: outlined(30, 22),
        printedArea: '30,79 m²',
      }),
      room({
        id: 'room-3',
        points: square(0.1, 0.6, 0.2),
        measurement: outlined(12, 14),
        printedArea: '12,31 m²',
      }),
      room({
        id: 'room-4',
        label: '1.04',
        name: 'Abstellraum',
        points: square(0.6, 0.6, 0.2),
        labelAt: [0.7, 0.7],
        measurement: outlined(4, 10),
        printedArea: '4,16 m²',
      }),
    ])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    expect(screen.queryByTestId('plan-room-stamp')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await open(sheet, 0.7, 0.7)
    expect(screen.getByTestId('plan-room-stamp')).toHaveTextContent('Stamp 4,16 m² · differs')
  })

  it('takes Messen in hand to set the scale from there', async () => {
    serve(offByScale())
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    const popover = await scalePopover()
    fireEvent.click(within(popover).getByRole('button', { name: 'Set scale' }))

    expect(screen.getByTestId('tool-in-hand')).toHaveTextContent('measure')
    expect(screen.getByTestId('scale-setting')).toHaveTextContent('true')
  })

  it('offers the plan’s „Check the scale“ under „How measured“ while the scale is in doubt, with Messen in hand', async () => {
    serve(offByScale())
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    fireEvent.click(within(card).getByRole('button', { name: 'How measured' }))
    fireEvent.click(within(card).getByRole('button', { name: 'Check the scale' }))

    expect(screen.getByTestId('tool-in-hand')).toHaveTextContent('measure')
    expect(screen.getByTestId('scale-open')).toHaveTextContent('true')
  })

  it('offers no „Check the scale“ on the card once the scale is confirmed', async () => {
    serve([KITCHEN, LIVING, BATH])
    const confirmed = await planWithRooms()
    const card = await open(confirmed, 0.25, 0.25)
    fireEvent.click(within(card).getByRole('button', { name: 'How measured' }))
    expect(within(card).getByTestId('plan-room-measured')).toBeInTheDocument()
    expect(within(card).queryByTestId('plan-room-check-scale')).toBeNull()
  })

  it('offers no „Check the scale“ on the card where the stamps hold the estimated scale', async () => {
    serve([
      room({ measurement: estimated(20), printedArea: '20,00 m²' }),
      room({ id: 'room-2', points: square(0.5, 0.1, 0.4), measurement: estimated(30), printedArea: '30,00 m²' }),
    ])
    const sheet = await planWithRooms()
    const card = await open(sheet, 0.25, 0.25)
    fireEvent.click(within(card).getByRole('button', { name: 'How measured' }))
    expect(within(card).getByTestId('plan-room-measured')).toBeInTheDocument()
    expect(within(card).queryByTestId('plan-room-check-scale')).toBeNull()
  })

  it('offers no „Check the scale“ on the card where Messen is not offered', async () => {
    serve(offByScale())
    const sheet = await planWithRooms({ measureOffered: false })
    const card = await open(sheet, 0.25, 0.25)
    fireEvent.click(within(card).getByRole('button', { name: 'How measured' }))
    expect(within(card).getByTestId('plan-room-measured')).toBeInTheDocument()
    expect(within(card).queryByTestId('plan-room-check-scale')).toBeNull()
  })

  it('offers no „Set scale“ where Messen is not offered', async () => {
    serve(offByScale())
    const sheet = await planWithRooms({ measureOffered: false })
    await open(sheet, 0.25, 0.25)
    const popover = await scalePopover()
    expect(within(popover).getByTestId('scale-suggestion')).toBeInTheDocument()
    expect(within(popover).queryByRole('button', { name: 'Set scale' })).toBeNull()
  })

  it('asks for the scale on a page without one, though the room has no area', async () => {
    const unscaled = {
      code: 'uncalibrated' as const,
      reason: 'No scale',
      remedy: 'Set the scale',
      scaleState: 'uncalibrated' as const,
      candidates: [],
    }
    serve([
      room({ measurement: null, noNumber: unscaled }),
      room({ id: 'room-2', points: square(0.5, 0.1, 0.4), measurement: null, noNumber: unscaled }),
    ])
    const sheet = await planWithRooms()
    await open(sheet, 0.25, 0.25)
    const popover = await scalePopover()
    expect(within(popover).getByTestId('scale-suggestion')).toHaveTextContent(
      'No scale found · areas without value'
    )
  })
})
