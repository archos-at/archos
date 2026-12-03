import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { renderHook } from '@testing-library/react'
import { render, screen } from '@/test-utils'
import type { ShownHit } from '../../../lib/sheet-pointing'
import { CountCard, type CountCardProps, type CountKinds } from './count-card'
import { RoomCard } from './sheet-cards'
import { SheetDock } from './sheet-dock'
import { SHEET_HINT_KEY, SheetHint, useSheetHint } from './sheet-hint'
import { SheetReadLine } from './sheet-read-line'

const box = (x: number): [number, number, number, number] => [x, 0.1, 0.02, 0.02]
const HITS: ShownHit[] = [
  { box: box(0.1), sure: true, accepted: false, place: null, index: 0 },
  { box: box(0.3), sure: true, accepted: false, place: null, index: 1 },
  { box: box(0.5), sure: false, accepted: false, place: 1, index: 2 },
]
const THREE_TO_CHECK: ShownHit[] = [
  ...HITS.slice(0, 2),
  { box: box(0.5), sure: false, accepted: false, place: 1, index: 2 },
  { box: box(0.6), sure: true, accepted: true, place: 2, index: 3 },
  { box: box(0.7), sure: false, accepted: false, place: 3, index: 4 },
  { box: box(0.8), sure: false, accepted: false, place: 4, index: 5 },
]

const countCard = (overrides: Partial<CountCardProps> = {}) => {
  const props: CountCardProps = {
    phase: 'counted',
    label: 'Doors',
    how: 'symbol',
    hits: HITS,
    places: 1,
    scope: 'sheet',
    scan: false,
    partial: false,
    kept: false,
    current: null,
    onStep: vi.fn(),
    onFocusHit: vi.fn(),
    onDecide: vi.fn(),
    onScope: vi.fn(),
    onAsk: vi.fn(),
    onAnother: vi.fn(),
    onRetry: vi.fn(),
    onKeep: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  render(<CountCard {...props} />)
  return props
}

describe('the count card', () => {
  it('counts the sure places and asks about the unsure one, numbered as on the sheet', async () => {
    const props = countCard()
    expect(screen.getByRole('dialog', { name: 'Doors' })).toBeInTheDocument()
    expect(screen.getByTestId('sheet-count-number')).toHaveTextContent('2')
    expect(screen.getByText('on this sheet')).toBeInTheDocument()
    expect(screen.getByTestId('sheet-count-check')).toHaveTextContent('1 place to check')
    expect(screen.getByTestId('sheet-count-step')).toHaveTextContent('Place 1 of 1')
    await userEvent.click(screen.getByTestId('sheet-count-unsure-keep'))
    expect(props.onDecide).toHaveBeenCalledWith(2, true)
    await userEvent.click(screen.getByTestId('sheet-count-unsure-remove'))
    expect(props.onDecide).toHaveBeenCalledWith(2, false)
  })

  it('steps through the places to check one at a time, never as a wall of rows', async () => {
    const props = countCard({ hits: THREE_TO_CHECK, places: 4, current: 4 })
    expect(screen.getAllByTestId('sheet-count-step')).toHaveLength(1)
    expect(screen.getByTestId('sheet-count-check')).toHaveTextContent('3 places to check')
    expect(screen.getByTestId('sheet-count-step')).toHaveTextContent('Place 3 of 4')
    expect(screen.getByTestId('sheet-count-number')).toHaveTextContent('3')
    await userEvent.click(screen.getByTestId('sheet-count-next'))
    expect(props.onStep).toHaveBeenLastCalledWith(5)
    await userEvent.click(screen.getByTestId('sheet-count-previous'))
    expect(props.onStep).toHaveBeenLastCalledWith(2)
    await userEvent.hover(screen.getByTestId('sheet-count-step'))
    expect(props.onFocusHit).toHaveBeenLastCalledWith(4)
    await userEvent.unhover(screen.getByTestId('sheet-count-step'))
    expect(props.onFocusHit).toHaveBeenLastCalledWith(null)
  })

  it('says every place is checked once none is left open', () => {
    countCard({ hits: HITS.slice(0, 2), places: 1 })
    expect(screen.getByTestId('sheet-count-checked')).toHaveTextContent('All places checked.')
  })

  it('words the line by how the count was asked', () => {
    countCard({ how: 'words', label: 'Toilets' })
    expect(screen.getByTestId('sheet-count-line')).toHaveTextContent(/found is marked/)
    expect(screen.getByTestId('sheet-count-line')).not.toHaveTextContent(/like the one you picked/)
  })

  it('says the area and offers the whole sheet again', async () => {
    const props = countCard({ scope: 'area' })
    expect(screen.getByText('in this area')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-whole'))
    expect(props.onScope).toHaveBeenCalledWith('sheet')
  })

  it('narrows to an area', async () => {
    const props = countCard()
    await userEvent.click(screen.getByTestId('sheet-count-area'))
    expect(props.onScope).toHaveBeenCalledWith('picking')
  })

  const KINDS = [
    { kind: 'Tür', label: 'Tür', found: 23 },
    { kind: 'Fenster', label: 'Fenster', found: 17 },
    { kind: 'other', label: 'Other', found: 9 },
    { kind: 'WC', label: 'WC', found: 6 },
  ]
  const kinds = (overrides: Partial<CountKinds> = {}): CountKinds => ({ reading: false, shown: KINDS, current: null, onPick: vi.fn(), ...overrides })

  it('shows what is on the plan with how many, the kind counted pressed, and recounts by another', async () => {
    const shown = kinds({ current: 'Tür' })
    countCard({ kinds: shown })
    const row = screen.getByRole('group', { name: 'On this sheet' })
    expect(row).toHaveAttribute('data-testid', 'sheet-count-kinds')
    const chips = screen.getAllByTestId('sheet-count-kind')
    expect(chips.map((chip) => chip.textContent)).toEqual(['Tür23', 'Fenster17', 'WC6'])
    expect(screen.getByRole('button', { name: 'Tür 23' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Fenster 17' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Tür 23' }))
    expect(shown.onPick).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Fenster 17' }))
    expect(shown.onPick).toHaveBeenCalledWith('Fenster')
    expect(screen.queryByTestId('sheet-count-suggestions')).not.toBeInTheDocument()
  })

  it('shows eight kinds at first and the rest behind one press, the one counted always among them', async () => {
    const many = Array.from({ length: 11 }, (_, at) => ({ kind: `kind ${at + 1}`, label: `Kind ${at + 1}`, found: 20 - at }))
    countCard({ kinds: kinds({ shown: many, current: 'kind 10' }) })
    expect(screen.getAllByTestId('sheet-count-kind')).toHaveLength(9)
    expect(screen.getByRole('button', { name: 'Kind 10 11' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
    expect(screen.getAllByTestId('sheet-count-kind')).toHaveLength(11)
    expect(screen.queryByTestId('sheet-count-kinds-more')).not.toBeInTheDocument()
  })

  it('says nothing about the plan when it could not be read', () => {
    countCard({ kinds: kinds({ shown: [] }) })
    expect(screen.queryByTestId('sheet-count-kinds')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sheet-count-kinds-reading')).not.toBeInTheDocument()
  })

  it('says when there is only this one', () => {
    countCard({ hits: HITS.slice(0, 1), places: 0 })
    expect(screen.getByTestId('sheet-count-line')).toHaveTextContent('Only this one on the sheet.')
  })

  it('says none was found and keeps nothing', () => {
    countCard({ hits: [], places: 0, how: 'words', label: 'Toilets' })
    expect(screen.getByTestId('sheet-count-number')).toHaveTextContent('0')
    expect(screen.getByTestId('sheet-count-line')).toHaveTextContent('None found on this sheet.')
    expect(screen.queryByTestId('sheet-count-keep')).not.toBeInTheDocument()
  })

  it('offers to try again when the count failed', async () => {
    const props = countCard({ phase: 'failed' })
    expect(screen.getByRole('dialog', { name: 'The count did not work this time' })).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-retry'))
    expect(props.onRetry).toHaveBeenCalled()
  })

  it('never says 0 when the sheet could not be looked at', () => {
    countCard({ phase: 'unread', hits: [] })
    expect(screen.getByRole('dialog', { name: /could not look at the sheet this time/ })).toBeInTheDocument()
    expect(screen.queryByTestId('sheet-count-number')).not.toBeInTheDocument()
    expect(screen.getByTestId('sheet-count-retry')).toBeInTheDocument()
  })

  it('says a count may be short when the sheet was only partly looked at', async () => {
    const props = countCard({ partial: true })
    expect(screen.getByTestId('sheet-count-partial')).toHaveTextContent(/a few may be missing/)
    await userEvent.click(screen.getByTestId('sheet-count-retry'))
    expect(props.onRetry).toHaveBeenCalled()
  })

  it('counts what the person types', async () => {
    const props = countCard({ phase: 'asking' })
    expect(screen.getByRole('dialog', { name: 'What should be counted?' })).toBeInTheDocument()
    expect(screen.getByTestId('sheet-count-words-submit')).toBeDisabled()
    const field = screen.getByTestId('sheet-count-words')
    expect([field.getAttribute('autocapitalize'), field.getAttribute('autocorrect'), field.getAttribute('spellcheck')]).toEqual(['none', 'off', 'false'])
    await userEvent.type(screen.getByTestId('sheet-count-words'), 'toilets{Enter}')
    expect(props.onAsk).toHaveBeenCalledWith('toilets')
  })

  it('reads the plan quietly while the person may already type, then offers what is on it', async () => {
    const reading = countCard({ phase: 'asking', kinds: kinds({ reading: true, shown: [] }) })
    expect(screen.getByTestId('sheet-count-kinds-reading')).toHaveTextContent('Reading the sheet …')
    expect(screen.queryByTestId('sheet-count-kind')).not.toBeInTheDocument()
    await userEvent.type(screen.getByTestId('sheet-count-words'), 'toilets{Enter}')
    expect(reading.onAsk).toHaveBeenCalledWith('toilets')
  })

  it('counts a kind on the plan with one press while asking', async () => {
    const shown = kinds()
    countCard({ phase: 'asking', kinds: shown })
    expect(screen.queryByTestId('sheet-count-kinds-reading')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('sheet-count-kind').every((chip) => chip.getAttribute('aria-pressed') === 'false')).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'WC 6' }))
    expect(shown.onPick).toHaveBeenCalledWith('WC')
  })

  it('asks with the input alone when the plan could not be read', () => {
    countCard({ phase: 'asking', kinds: kinds({ shown: [] }) })
    expect(screen.queryByTestId('sheet-count-kinds')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sheet-count-kinds-reading')).not.toBeInTheDocument()
    expect(screen.getByTestId('sheet-count-words')).toBeInTheDocument()
  })

  it('lets the keyboard reach and scroll the card body', () => {
    countCard()
    const body = screen.getByTestId('sheet-count-card-body')
    expect(body).toHaveAttribute('tabindex', '0')
    expect(body).toHaveAccessibleName('Doors')
  })

  it('counts something else from a result', async () => {
    const props = countCard()
    await userEvent.click(screen.getByTestId('sheet-count-another'))
    expect(props.onAnother).toHaveBeenCalled()
  })

  it('names what was not looked at, the symbols left out and a legend’s sample, each with what to do', async () => {
    const props = countCard({ notes: { exampleInLegend: true, notLookedAt: 2, leftOut: 7 } })
    expect(screen.getByTestId('sheet-count-legend')).toHaveTextContent('The one you picked is the legend’s sample, so it is not counted.')
    expect(screen.getByTestId('sheet-count-not-looked-at')).toHaveTextContent('2 places could not be looked at.')
    expect(screen.getByTestId('sheet-count-left-out')).toHaveTextContent('7 more were not looked at. Frame a smaller area to count the rest.')
    await userEvent.click(screen.getByTestId('sheet-count-retry'))
    expect(props.onRetry).toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('sheet-count-left-out-area'))
    expect(props.onScope).toHaveBeenCalledWith('picking')
  })

  it('shows no number when the engine gave none, and why, with try again', async () => {
    const props = countCard({ phase: 'refused', hits: [] })
    expect(screen.getByRole('dialog', { name: 'Nothing was counted this time' })).toHaveTextContent('This is not a count of zero.')
    expect(screen.queryByTestId('sheet-count-number')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-retry'))
    expect(props.onRetry).toHaveBeenCalled()
  })

  it('has one primary action, keeping the count; the rest stay quiet', () => {
    countCard({ findings: <span data-testid="findings" /> })
    expect(screen.getByTestId('sheet-count-keep').className).toContain('bg-primary')
    for (const quiet of ['sheet-count-area', 'sheet-count-another']) expect(screen.getByTestId(quiet).className).not.toMatch(/bg-primary|bg-sheet/)
  })

  it('stays a bar on a phone, asks about the place there, and opens on a tap', async () => {
    const props = countCard({ compact: true, hits: THREE_TO_CHECK, places: 4, current: 4 })
    expect(screen.getByTestId('sheet-count-card')).toHaveAttribute('data-compact')
    expect(screen.getByTestId('sheet-count-number')).toHaveTextContent('3')
    expect(screen.getByTestId('sheet-count-step')).toHaveTextContent('Place 3 of 4')
    expect(screen.queryByTestId('sheet-count-keep')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-unsure-keep'))
    expect(props.onDecide).toHaveBeenCalledWith(4, true)
    await userEvent.click(screen.getByTestId('sheet-count-expand'))
    expect(screen.getByTestId('sheet-count-keep')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-card-collapse'))
    expect(screen.getByTestId('sheet-count-card')).toHaveAttribute('data-compact')
  })

  it('says in the bar when some may be missing, and says nothing when the count is whole', () => {
    const { unmount } = render(<span />)
    unmount()
    countCard({ compact: true, hits: HITS.slice(0, 2), places: 0 })
    expect(screen.queryByTestId('sheet-count-missing')).not.toBeInTheDocument()
  })

  it.each([
    ['partly looked at', { partial: true }],
    ['places not looked at', { notes: { exampleInLegend: false, notLookedAt: 2, leftOut: 0 } }],
    ['symbols left out', { notes: { exampleInLegend: false, notLookedAt: 0, leftOut: 5 } }],
  ])('says in the bar that some may be missing when %s', (_, overrides) => {
    countCard({ compact: true, ...overrides })
    expect(screen.getByTestId('sheet-count-missing')).toHaveTextContent('some may be missing')
  })
})

describe('the room card', () => {
  const room = { name: 'Zimmer 2', number: '1.07', measurement: null, printedArea: '33,10 m²', scan: true }

  it('shows the printed area as printed when nothing could be measured', () => {
    render(<RoomCard room={room} kept={false} keeping={false} onKeep={null} onAsk={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText('33,10 m²')).toBeInTheDocument()
    expect(screen.getByText('as printed on the sheet')).toBeInTheDocument()
    expect(screen.queryByTestId('sheet-room-keep')).not.toBeInTheDocument()
  })

  it('says why a room whose walls do not close has no area', () => {
    render(<RoomCard room={{ ...room, printedArea: null, open: true }} kept={false} keeping={false} onKeep={null} onAsk={null} onClose={vi.fn()} />)
    expect(screen.getByText('No area: its walls do not close on the sheet')).toBeInTheDocument()
  })
})

describe('the read strip', () => {
  it('says what was read on the sheet', () => {
    render(<SheetReadLine reading={{ state: 'read', scan: false, rooms: 9, printedAreas: 8, symbols: [{ words: 'Tür', count: 6 }, { words: 'socket outlets', count: 12 }], scaleRatio: 100 }} />)
    expect(screen.getByTestId('sheet-read-line')).toHaveTextContent('9 rooms, Tür: 6, Socket outlets: 12, scale 1:100')
  })

  it('says a scanned sheet measures approximately, never that it cannot', () => {
    render(<SheetReadLine reading={{ state: 'read', scan: true, rooms: 9, printedAreas: 8, symbols: [], scaleRatio: null }} />)
    expect(screen.getByTestId('sheet-read-line')).toHaveTextContent('Scanned sheet: measuring is approximate.')
  })
})

describe('the dock', () => {
  const dock = (overrides: Partial<Parameters<typeof SheetDock>[0]> = {}) => {
    const props = {
      tool: 'select' as const,
      onTool: vi.fn(),
      canComment: true,
      canAsk: true,
      compare: { older: { name: 'Index-B.pdf', onPick: vi.fn() }, other: null, list: vi.fn() },
      layers: { rooms: false, roomsReady: true, onRooms: vi.fn() },
      ...overrides,
    }
    render(<SheetDock {...props} />)
    return props
  }

  it('starts a count from the bar', async () => {
    const props = dock()
    await userEvent.click(screen.getByTestId('sheet-dock-count'))
    expect(props.onTool).toHaveBeenCalledWith('count')
  })

  it('arms comment and ask from the same bar', async () => {
    const props = dock()
    await userEvent.click(screen.getByTestId('sheet-dock-comment'))
    expect(props.onTool).toHaveBeenCalledWith('comment')
    await userEvent.click(screen.getByTestId('sheet-dock-ask'))
    expect(props.onTool).toHaveBeenCalledWith('ask')
  })

  it('compares with an older revision or a room list', async () => {
    const props = dock()
    await userEvent.click(screen.getByTestId('sheet-dock-compare'))
    await userEvent.click(await screen.findByTestId('sheet-compare-older'))
    expect(props.compare.older?.onPick).toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('sheet-dock-compare'))
    await userEvent.click(await screen.findByTestId('sheet-compare-list'))
    expect(props.compare.list).toHaveBeenCalled()
  })

  it('shows the rooms layer', async () => {
    const props = dock()
    await userEvent.click(screen.getByTestId('sheet-dock-layers'))
    await userEvent.click(await screen.findByTestId('sheet-layer-rooms'))
    expect(props.layers.onRooms).toHaveBeenCalledWith(true)
  })
})

describe('the first-look hint', () => {
  it('says what a click does with a mouse, and what a tap and a hold do on a touch screen', () => {
    const { unmount } = render(<SheetHint touch={false} />)
    expect(screen.getByTestId('sheet-hint')).toHaveTextContent('Click a room for its area · click a symbol to count all alike · drag to measure')
    unmount()
    render(<SheetHint touch />)
    expect(screen.getByTestId('sheet-hint')).toHaveTextContent('Tap a room for its area · tap a symbol to count all alike · hold and drag to measure')
  })

  it('shows until the first room, count or measurement, and stays gone after', () => {
    window.localStorage.removeItem(SHEET_HINT_KEY)
    const first = renderHook(({ done }) => useSheetHint(done), { initialProps: { done: false } })
    expect(first.result.current).toBe(true)
    first.rerender({ done: true })
    expect(first.result.current).toBe(false)
    first.unmount()
    const again = renderHook(() => useSheetHint(false))
    expect(again.result.current).toBe(false)
    window.localStorage.removeItem(SHEET_HINT_KEY)
  })
})
