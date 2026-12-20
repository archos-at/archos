import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import type { ShownHit } from '../../../lib/sheet-pointing'
import { CountCard, type CountCardProps } from './count-card'
import { RoomCard } from './sheet-cards'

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

  it('names what was not looked at, the symbols left out and a legend’s sample, each with what to do', async () => {
    const props = countCard({ notes: { exampleInLegend: true, notLookedAt: 2, leftOut: 7, unread: 0 } })
    expect(screen.getByTestId('sheet-count-legend')).toHaveTextContent('The one you picked is the legend’s sample, so it is not counted.')
    expect(screen.getByTestId('sheet-count-not-looked-at')).toHaveTextContent('2 places could not be looked at.')
    expect(screen.getByTestId('sheet-count-left-out')).toHaveTextContent('7 more were not looked at. Frame a smaller area to count the rest.')
    await userEvent.click(screen.getByTestId('sheet-count-retry'))
    expect(props.onRetry).toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('sheet-count-left-out-area'))
    expect(props.onScope).toHaveBeenCalledWith('picking')
  })

  it('says a part of the sheet left unread is not a count of zero there, with a way to frame it', async () => {
    const props = countCard({ notes: { exampleInLegend: false, notLookedAt: 0, leftOut: 0, unread: 2 } })
    expect(screen.getByTestId('sheet-count-unread-areas')).toHaveTextContent('2 parts of the sheet were not looked at in time, so nothing there is counted. That is not a count of zero there.')
    await userEvent.click(screen.getByTestId('sheet-count-unread-area'))
    expect(props.onScope).toHaveBeenCalledWith('picking')
  })

  it('shows no number when the engine gave none, and why, with try again', async () => {
    const props = countCard({ phase: 'refused', hits: [] })
    expect(screen.getByRole('dialog', { name: 'Nothing was counted this time' })).toHaveTextContent('This is not a count of zero.')
    expect(screen.queryByTestId('sheet-count-number')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('sheet-count-retry'))
    expect(props.onRetry).toHaveBeenCalled()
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
    ['places not looked at', { notes: { exampleInLegend: false, notLookedAt: 2, leftOut: 0, unread: 0 } }],
    ['symbols left out', { notes: { exampleInLegend: false, notLookedAt: 0, leftOut: 5, unread: 0 } }],
    ['parts of the sheet left unread', { notes: { exampleInLegend: false, notLookedAt: 0, leftOut: 0, unread: 1 } }],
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

  it('names each call the drawing does not settle as one, with the area had it gone the other way', () => {
    const measurement: TapeMeasurement = {
      quantity: 'area',
      value: 23.6,
      unit: 'm2',
      low: 23.55,
      high: 23.65,
      provenance: 'vector_verified',
      scaleState: 'verified',
      scaleRatio: 100,
      printed: null,
      perimeter: 20.1,
      verdict: null,
      reasons: [],
      points: [],
      judgements: [
        { kind: 'annexes', count: 1, otherwise: 21.4, widestM: null },
        { kind: 'piers', count: 2, otherwise: 24.1, widestM: null },
        { kind: 'wide_openings', count: 1, otherwise: null, widestM: 1.45 },
      ],
    }
    render(<RoomCard room={{ ...room, measurement, scan: false }} kept={false} keeping={false} onKeep={null} onAsk={null} onClose={vi.fn()} />)

    expect(screen.getByTestId('sheet-room-judgements')).toHaveTextContent('Assumed')
    expect(screen.getAllByTestId('sheet-room-judgement').map((line) => line.textContent)).toEqual([
      'Includes 1 small room off it · 21.40 m² without it',
      'Leaves out 2 piers · 24.10 m² with them',
      'Ends at an opening of 1.45 m',
    ])
  })

  it('says nothing more when the reading had nothing to assume', () => {
    const measurement = { quantity: 'area', value: 12, unit: 'm2', low: 11.95, high: 12.05, provenance: 'vector_verified', scaleState: 'verified', scaleRatio: 100, printed: null, verdict: null, reasons: [], points: [] } as TapeMeasurement
    render(<RoomCard room={{ ...room, measurement }} kept={false} keeping={false} onKeep={null} onAsk={null} onClose={vi.fn()} />)
    expect(screen.queryByTestId('sheet-room-judgements')).not.toBeInTheDocument()
  })
})
