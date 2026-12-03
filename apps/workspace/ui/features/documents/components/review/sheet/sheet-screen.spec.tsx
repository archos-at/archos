import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { renderHook } from '@testing-library/react'
import { render, screen } from '@/test-utils'
import { CountCard, RoomCard } from './sheet-cards'
import { SheetDock } from './sheet-dock'
import { SHEET_HINT_KEY, SheetHint, useSheetHint } from './sheet-hint'
import { SheetReadLine } from './sheet-read-line'

const HITS = [
  { box: [0.1, 0.1, 0.02, 0.02] as [number, number, number, number], sure: true, index: 0 },
  { box: [0.3, 0.1, 0.02, 0.02] as [number, number, number, number], sure: true, index: 1 },
  { box: [0.5, 0.1, 0.02, 0.02] as [number, number, number, number], sure: false, index: 2 },
]

const countCard = (overrides: Partial<Parameters<typeof CountCard>[0]> = {}) => {
  const props = {
    label: 'Door',
    hits: HITS,
    scope: 'sheet' as const,
    scan: false,
    counting: false,
    kept: false,
    onScope: vi.fn(),
    onKeepUnsure: vi.fn(),
    onRemoveUnsure: vi.fn(),
    onKeep: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  render(<CountCard {...props} />)
  return props
}

describe('the count card', () => {
  it('counts the sure places and asks about the unsure one', async () => {
    const props = countCard()
    expect(screen.getByText('Door · 2 on this sheet')).toBeInTheDocument()
    expect(screen.getByTestId('sheet-count')).toHaveAttribute('data-unsure', '1')
    await userEvent.click(screen.getByTestId('sheet-count-unsure-keep'))
    expect(props.onKeepUnsure).toHaveBeenCalledWith(2)
    await userEvent.click(screen.getByTestId('sheet-count-unsure-remove'))
    expect(props.onRemoveUnsure).toHaveBeenCalledWith(2)
  })

  it('narrows to an area and goes back to the whole sheet', async () => {
    const props = countCard()
    await userEvent.click(screen.getByTestId('sheet-count-area'))
    expect(props.onScope).toHaveBeenCalledWith('picking')
  })

  it('says the area in its title and offers the whole sheet again', async () => {
    const props = countCard({ scope: 'area' })
    expect(screen.getByText('Door · 2 in this area')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-whole'))
    expect(props.onScope).toHaveBeenCalledWith('sheet')
  })

  it('offers what else the engine saw, to count next', async () => {
    const onSuggestion = vi.fn()
    countCard({ suggestions: [{ kind: 'window', label: 'Window', found: 4 }], onSuggestion })
    await userEvent.click(screen.getByText('Window · 4'))
    expect(onSuggestion).toHaveBeenCalledWith('window')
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
    render(<SheetReadLine reading={{ state: 'read', scan: false, rooms: 9, printedAreas: 8, symbols: [{ label: 'Door', count: 6 }], scaleRatio: 100 }} />)
    expect(screen.getByTestId('sheet-read-line')).toHaveTextContent('9 rooms, 6 × Door, scale 1:100')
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
