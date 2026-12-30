// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { fireEvent, render as renderPlain, screen, within } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { IDLE_TAPE, type SheetTape } from '../../../hooks/use-sheet-tape'
import { view } from '../review.fixtures'
import { measureKey, tapeInHand } from './measure-keys'
import { MeasureLayer, type MeasureLayerReview } from './measure-layer'
import { MeasureModeStrip } from './measure-mode-strip'
import { MeasureReadingLines, type ShownReading } from './measure-reading'
import { MeasureStack } from './measure-stack'

const SIZE = { width: 1000, height: 1000 }

const german = (ui: ReactElement) => (
  <I18nProvider initialLocale="de">
    {ui}
  </I18nProvider>
)
const render = (ui: ReactElement) => {
  const result = renderPlain(german(ui))
  return { ...result, rerender: (next: ReactElement) => result.rerender(german(next)) }
}

const READING: TapeMeasurement = {
  quantity: 'length',
  value: 3,
  unit: 'm',
  low: 2.98,
  high: 3.02,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  verdict: null,
  reasons: [],
  points: [],
}

const tapeWith = (overrides: Partial<SheetTape> = {}): SheetTape => ({
  ...IDLE_TAPE,
  available: true,
  active: true,
  setMode: vi.fn(),
  pointer: vi.fn(),
  add: vi.fn(),
  undo: vi.fn(),
  finish: vi.fn(),
  clear: vi.fn(),
  ...overrides,
})

const KEPT = view({
  id: 'ann_m',
  number: 4,
  shape: 'line',
  kind: 'hint',
  points: [
    [0.1, 0.1],
    [0.4, 0.1],
  ],
  reading: {
    value: 3,
    unit: 'm',
    low: 2.98,
    high: 3.02,
    provenance: 'vector_verified',
    scaleState: 'verified',
    scaleRatio: 100,
    printed: null,
  },
})

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 1000,
    height: 1000,
    right: 1000,
    bottom: 1000,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })
})
afterEach(() => vi.restoreAllMocks())

describe('measureKey', () => {
  const review = (tool: DocumentReview['tool'], tape: SheetTape) => ({
    tool,
    setTool: vi.fn(),
    tape,
  })

  it('toggles the tool with m only where measuring is offered', () => {
    const off = review('select', tapeWith({ available: false }))
    expect(measureKey('m', off)).toBe(false)
    expect(off.setTool).not.toHaveBeenCalled()
    const on = review('select', tapeWith())
    expect(measureKey('m', on)).toBe(true)
    expect(on.setTool).toHaveBeenCalledWith('measure')
    const back = review('measure', tapeWith())
    measureKey('m', back)
    expect(back.setTool).toHaveBeenCalledWith('select')
  })

  it('takes up the drawn measurement with d, only with the tool in hand, and has no key for a path', () => {
    const tape = tapeWith()
    expect(measureKey('d', review('select', tape))).toBe(false)
    expect(measureKey('d', review('measure', tape))).toBe(true)
    expect(tape.setMode).toHaveBeenLastCalledWith('drawn')
    expect(measureKey('w', review('measure', tape))).toBe(false)
    expect(measureKey('f', review('measure', tape))).toBe(false)
  })

  it('finishes with Enter when it can, and takes back a point with Backspace only when there is one', () => {
    const idle = tapeWith()
    expect(measureKey('enter', review('measure', idle))).toBe(false)
    expect(measureKey('backspace', review('measure', idle))).toBe(false)
    expect(idle.undo).not.toHaveBeenCalled()
    const placing = tapeWith({ canFinish: true, points: [[0.1, 0.1]] })
    expect(measureKey('enter', review('measure', placing))).toBe(true)
    expect(placing.finish).toHaveBeenCalled()
    expect(measureKey('backspace', review('measure', placing))).toBe(true)
    expect(placing.undo).toHaveBeenCalled()
  })

  it('holds the tape in hand while points are down or an answer is shown', () => {
    expect(tapeInHand({ tool: 'measure', tape: tapeWith() })).toBe(false)
    expect(tapeInHand({ tool: 'measure', tape: tapeWith({ points: [[0.1, 0.1]] }) })).toBe(true)
    expect(tapeInHand({ tool: 'measure', tape: tapeWith({ phase: 'refused' }) })).toBe(true)
    expect(tapeInHand({ tool: 'select', tape: tapeWith({ phase: 'refused' }) })).toBe(false)
  })
})

describe('the mode strip', () => {
  it('keeps Detect rooms focusable while it detects, and starts no second detection', async () => {
    const onDetectRooms = vi.fn()
    render(<MeasureModeStrip tape={tapeWith()} onExit={() => undefined} scale={null} onDetectRooms={onDetectRooms} detecting />)
    const press = screen.getByTestId('measure-detect-rooms')

    await userEvent.click(press)

    expect(press).toBeEnabled()
    expect(press).toHaveAttribute('aria-disabled', 'true')
    expect(onDetectRooms).not.toHaveBeenCalled()
  })

  it('offers undo while placing and Fertig once two points are down', async () => {
    const tape = tapeWith({ points: [[0.1, 0.1]], canFinish: false })
    const { rerender } = render(
      <MeasureModeStrip tape={tape} onExit={() => undefined} scale={null} />
    )
    expect(screen.getByTestId('measure-finish')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Letzten Punkt zurücknehmen' }))
    expect(tape.undo).toHaveBeenCalled()
    const ready = { ...tape, canFinish: true }
    rerender(<MeasureModeStrip tape={ready} onExit={() => undefined} scale={null} />)
    await userEvent.click(screen.getByTestId('measure-finish'))
    expect(ready.finish).toHaveBeenCalled()
  })
})

describe('the measure stack', () => {
  const stack = (tape: SheetTape, tool: DocumentReview['tool'] = 'measure', touch = false) =>
    render(<MeasureStack review={{ tool, setTool: vi.fn(), tape }} page={1} touch={touch} scale={<span />} />)
  const hint = () => screen.getByTestId('review-tool-hint')

  it('shows nothing unless the tool is in hand and offered', () => {
    stack(tapeWith(), 'select')
    stack(tapeWith({ available: false }))
    expect(screen.queryByTestId('measure-mode-strip')).toBeNull()
  })

  it('says the next step as points are placed, in touch words on a touch screen', () => {
    const { rerender } = stack(tapeWith())
    expect(hint()).toHaveTextContent('Klicken Sie auf den ersten Punkt, oder ziehen Sie ein Rechteck auf · Esc bricht ab')
    expect(hint()).toHaveAttribute('role', 'status')
    const at = (count: number) =>
      Array.from({ length: count }, (_, i): [number, number] => [0.1 * (i + 1), 0.1])
    rerender(
      <MeasureStack
        scale={<span />}
        review={{
          tool: 'measure',
          setTool: vi.fn(),
          tape: tapeWith({ page: 1, points: at(1) }),
        }}
        page={1}
        touch={false}
      />
    )
    expect(hint()).toHaveTextContent('Nächsten Punkt anklicken; Enter oder Doppelklick beendet die Strecke')
    rerender(
      <MeasureStack
        scale={<span />}
        review={{
          tool: 'measure',
          setTool: vi.fn(),
          tape: tapeWith({ page: 1, points: at(3) }),
        }}
        page={1}
        touch={false}
      />
    )
    expect(hint()).toHaveTextContent('Enter oder Doppelklick beendet die Strecke, der erste Punkt schließt die Fläche')
    rerender(
      <MeasureStack
        scale={<span />}
        review={{ tool: 'measure', setTool: vi.fn(), tape: tapeWith() }}
        page={1}
        touch
      />
    )
    expect(hint()).toHaveTextContent(
      'Tippen Sie auf den ersten Punkt · Zum genauen Messen mit zwei Fingern hineinzoomen'
    )
  })

  it('says on a page without a scale that a line measures on the sheet, and that a room needs the scale', () => {
    const { rerender } = stack(tapeWith({ unscaled: () => true }))
    expect(hint()).toHaveTextContent('Ohne Maßstab: gemessen wird auf dem Blatt, in Millimetern · Klicken Sie auf den ersten Punkt, oder ziehen Sie ein Rechteck auf')
    expect(hint()).toHaveAttribute('role', 'status')
    expect(screen.getByTestId('measure-mode-drawn')).toBeEnabled()
    expect(screen.getByTestId('measure-mode-room')).toBeDisabled()
    rerender(
      <MeasureStack scale={<span />} review={{ tool: 'measure', setTool: vi.fn(), tape: tapeWith({ unscaled: () => true, mode: 'room' }) }} page={1} touch={false} />
    )
    expect(hint()).toHaveTextContent('Für diese Seite ist kein Maßstab bekannt.')
    expect(hint()).toHaveAttribute('role', 'alert')
  })

  it('says it is measuring, then says nothing over a reading', () => {
    const { rerender } = stack(tapeWith({ phase: 'measuring' }))
    expect(hint()).toHaveTextContent('Wird gemessen …')
    rerender(
      <MeasureStack
        scale={<span />}
        review={{ tool: 'measure', setTool: vi.fn(), tape: tapeWith({ phase: 'measured' }) }}
        page={1}
        touch={false}
      />
    )
    expect(screen.queryByTestId('review-tool-hint')).toBeNull()
  })

  it('falls back to the general refusal, and says a failure plainly', () => {
    const { rerender } = stack(tapeWith({ phase: 'refused' }))
    expect(hint()).toHaveTextContent('Das lässt sich hier nicht messen.')
    rerender(
      <MeasureStack
        scale={<span />}
        review={{ tool: 'measure', setTool: vi.fn(), tape: tapeWith({ phase: 'failed' }) }}
        page={1}
        touch={false}
      />
    )
    expect(hint()).toHaveTextContent('Das hat nicht geklappt. Bitte noch einmal versuchen.')
  })
})

describe('the measure layer', () => {
  const layer = (
    tape: SheetTape,
    { focused = true, annotations = [KEPT], selectedId = null as string | null, canAnnotate = true } = {}
  ) => {
    const review: MeasureLayerReview = { annotations, selectedId, select: vi.fn(), tape, setDraft: vi.fn(), canAnnotate }
    return {
      review,
      ...render(<MeasureLayer review={review} page={1} focused={focused} size={SIZE} />),
    }
  }

  it('captures the page only while the tool is active and the page focused', () => {
    layer(tapeWith(), { focused: false })
    expect(screen.queryByTestId('measure-capture-1')).toBeNull()
    layer(tapeWith({ active: false }))
    expect(screen.queryByTestId('measure-capture-1')).toBeNull()
  })

  it('turns pointer moves and clicks into page shares, clearing the selection', () => {
    const tape = tapeWith()
    const { review } = layer(tape)
    const capture = screen.getByTestId('measure-capture-1')
    fireEvent.pointerMove(capture, { clientX: 250, clientY: 500 })
    expect(tape.pointer).toHaveBeenCalledWith(1, [0.25, 0.5], SIZE, false)
    fireEvent.click(capture, { clientX: 100, clientY: 200 })
    expect(review.select).toHaveBeenCalledWith(null)
    expect(tape.add).toHaveBeenCalledWith(1, [0.1, 0.2], SIZE, false)
    fireEvent.pointerMove(capture, { clientX: 250, clientY: 500, ctrlKey: true })
    expect(tape.pointer).toHaveBeenLastCalledWith(1, [0.25, 0.5], SIZE, true)
    fireEvent.click(capture, { clientX: 100, clientY: 200, metaKey: true })
    expect(tape.add).toHaveBeenLastCalledWith(1, [0.1, 0.2], SIZE, true)
    fireEvent.pointerLeave(capture)
    expect(tape.pointer).toHaveBeenLastCalledWith(1, null, SIZE)
    fireEvent.doubleClick(capture)
    expect(tape.finish).toHaveBeenCalled()
  })

  it('labels a kept measure with its name and rounded value, and selects it on a click', async () => {
    const { review } = layer(tapeWith({ active: false }))
    const label = screen.getByTestId('measure-kept-ann_m')
    expect(label).toHaveTextContent('Tür ohne Feuerwiderstandskl… · 3,00 m')
    expect(label).toHaveAccessibleName('Anmerkung 4, Messung: Tür ohne Feuerwiderstandskl… · 3,00 m')
    await userEvent.click(label)
    expect(review.select).toHaveBeenCalledWith('ann_m')
  })

  it('lets a click on a kept label through to the drawing while a measurement is in hand', () => {
    layer(tapeWith({ active: true, page: 1, points: [[0.1, 0.1]] }))
    expect(screen.getByTestId('measure-kept-ann_m')).toHaveClass('pointer-events-none')
  })

  it('lets a kept label be selected while measuring when nothing is in hand', async () => {
    const { review } = layer(tapeWith({ active: true }))
    const label = screen.getByTestId('measure-kept-ann_m')
    expect(label).toHaveClass('pointer-events-auto')
    await userEvent.click(label)
    expect(review.select).toHaveBeenCalledWith('ann_m')
  })

  it('says the area closes when the pointer is back on the first corner', () => {
    const points: [number, number][] = [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]]
    layer(tapeWith({ active: true, page: 1, points, hover: { page: 1, at: [0.1, 0.1], kind: 'vertex', closing: true } }))
    expect(screen.getByTestId('measure-snap-tag')).toHaveTextContent('Fläche schließen')
  })

  it('labels each leg of a line of three points or more while it is drawn', () => {
    const points: [number, number][] = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.5]]
    layer(tapeWith({ page: 1, points, legs: [3, 4], provisional: { value: 7, unit: 'm' } }))
    expect(screen.getAllByTestId('measure-leg').map((leg) => leg.textContent)).toEqual(['3,00 m', '4,00 m'])
    expect(screen.getByTestId('measure-provisional')).toHaveTextContent('7,00 m')
  })

  it('shows a length on the sheet in millimetres, and keeps it once finished', () => {
    const points: [number, number][] = [[0.1, 0.1], [0.4, 0.1]]
    const { rerender, review } = layer(tapeWith({ page: 1, points, onSheet: true, provisional: { value: 0.126, unit: 'm' } }))
    expect(screen.getByTestId('measure-provisional')).toHaveTextContent('126 mm auf dem Blatt')
    rerender(
      <MeasureLayer
        review={{ ...review, tape: tapeWith({ page: 1, points, onSheet: true, phase: 'measured', provisional: { value: 0.126, unit: 'm' } }) }}
        page={1}
        focused
        size={SIZE}
      />
    )
    expect(screen.getByTestId('measure-value')).toHaveTextContent('126 mm auf dem Blatt')
  })

  it('turns a press dragged past a few pixels into a rectangle, and lets no click follow it', () => {
    const tape = tapeWith({ stretch: vi.fn() })
    layer(tape)
    const capture = screen.getByTestId('measure-capture-1')
    fireEvent.pointerDown(capture, { clientX: 100, clientY: 100, button: 0, pointerType: 'mouse' })
    fireEvent.pointerMove(capture, { clientX: 103, clientY: 102, buttons: 1 })
    expect(tape.stretch).not.toHaveBeenCalled()
    fireEvent.pointerMove(capture, { clientX: 300, clientY: 400, buttons: 1 })
    expect(tape.stretch).toHaveBeenLastCalledWith(1, [0.1, 0.1], [0.3, 0.4], SIZE, false, false)
    fireEvent.pointerUp(capture, { clientX: 300, clientY: 400 })
    expect(tape.stretch).toHaveBeenLastCalledWith(1, [0.1, 0.1], [0.3, 0.4], SIZE, false, true)
    fireEvent.click(capture, { clientX: 300, clientY: 400 })
    expect(tape.add).not.toHaveBeenCalled()
  })

  it('offers on touch to close a line of three points into an area', async () => {
    const close = vi.fn()
    const points: [number, number][] = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.5]]
    layer(tapeWith({ page: 1, points, canFinish: true, canClose: true, close, provisional: { value: 7, unit: 'm' } }))
    await userEvent.click(screen.getByTestId('measure-close-touch'))
    expect(close).toHaveBeenCalled()
  })

  it('unselects a selected kept measure on a second click', async () => {
    const { review } = layer(tapeWith({ active: false }), { selectedId: 'ann_m' })
    expect(screen.getByTestId('measure-kept-ann_m')).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByTestId('measure-kept-ann_m'))
    expect(review.select).toHaveBeenCalledWith(null)
  })

  it('leaves out measures from other pages, earlier revisions and closed ones', () => {
    const others = [
      { ...KEPT, id: 'a', page: 2 },
      { ...KEPT, id: 'b', onCurrentRevision: false },
      { ...KEPT, id: 'c', status: 'resolved' as const },
      { ...KEPT, id: 'd', shape: 'point' as const },
    ]
    const { container } = layer(tapeWith({ active: false }), { annotations: others })
    expect(container.querySelector('[data-testid^="measure-kept-"]')).toBeNull()
  })

  const placing = (overrides: Partial<SheetTape> = {}) =>
    tapeWith({
      page: 1,
      points: [
        [0.1, 0.1],
        [0.4, 0.1],
      ],
      kinds: ['vertex', 'vertex'],
      hover: { page: 1, at: [0.7, 0.3], kind: 'edge' },
      provisional: { value: 3, unit: 'm' },
      ...overrides,
    })
  const measured = (overrides: Partial<SheetTape> = {}) =>
    tapeWith({
      page: 1,
      points: [
        [0.1, 0.1],
        [0.4, 0.1],
      ],
      kinds: ['vertex', 'vertex'],
      phase: 'measured',
      reading: { ...READING, value: 3.004, low: 3.002, high: 3.006 },
      ...overrides,
    })

  it('shows the live length while placing, with no ≈ on a confirmed scale', () => {
    layer(placing(), { annotations: [] })
    const label = screen.getByTestId('measure-provisional')
    expect(label).toHaveTextContent(/^3,00 m$/)
    expect(label).toHaveAccessibleName('Vorläufig 3,00 m, wird beim Abschluss gemessen')
    expect(screen.getAllByTestId('measure-point')).toHaveLength(2)
    expect(screen.getByTestId('measure-hover')).toBeInTheDocument()
    expect(screen.queryByTestId('measure-as-note')).toBeNull()
  })

  it('draws two clicks as a length, with the resting pointer only a guide that never closes the shape', () => {
    layer(placing({ hover: { page: 1, at: [0.4, 0.1], kind: 'vertex' } }), { annotations: [] })
    const shape = screen.getByTestId('measure-shape')
    expect(shape).not.toHaveAttribute('data-closed')
    expect(shape.querySelector('[data-part="line"]')).toHaveAttribute('points', '100,100 400,100')
    expect(screen.getByTestId('measure-guide').querySelector('[data-part="line"]')).toHaveAttribute('points', '400,100 400,100')
    expect(screen.getByTestId('measure-provisional')).toHaveTextContent(/^3,00 m$/)
  })

  it('shows the live length along the guide to the pointer before the second click', () => {
    layer(placing({ points: [[0.1, 0.1]], kinds: ['vertex'], hover: { page: 1, at: [0.4, 0.1], kind: 'free' } }), { annotations: [] })
    expect(screen.getAllByTestId('measure-point')).toHaveLength(1)
    expect(screen.getByTestId('measure-guide').querySelector('[data-part="line"]')).toHaveAttribute('points', '100,100 400,100')
    expect(screen.getByTestId('measure-provisional')).toHaveTextContent(/^3,00 m$/)
  })

  it('takes up rooms with the pointer resting on the page before the first click', () => {
    layer(tapeWith({ mode: 'room', hover: { page: 1, at: [0.3, 0.3], kind: 'free' } }), { annotations: [] })
    expect(screen.getByTestId('measure-hover')).toBeInTheDocument()
    expect(screen.queryByTestId('measure-snap-tag')).toBeNull()
  })

  it('puts ≈ before the value only when the scale is in doubt', () => {
    layer(placing({ doubtful: true }), { annotations: [] })
    expect(screen.getByTestId('measure-provisional')).toHaveTextContent(/^≈ 3,00 m$/)
  })

  it('offers Fertig at the value on touch once the shape can end', () => {
    const tape = placing({ points: [[0.1, 0.1], [0.4, 0.1]], canFinish: true })
    layer(tape, { annotations: [] })
    fireEvent.click(screen.getByTestId('measure-finish-touch'))
    expect(tape.finish).toHaveBeenCalled()
    expect(tape.add).not.toHaveBeenCalled()
  })

  it('shows the engine value at the line once measured, with Als Anmerkung and nothing of the hover', () => {
    layer(measured(), { annotations: [] })
    expect(screen.queryByTestId('measure-provisional')).toBeNull()
    const chip = screen.getByTestId('measure-value')
    expect(within(chip).getByText(/^3,004 m$/)).toBeInTheDocument()
    expect(within(chip).getByRole('button', { name: 'Als Anmerkung' })).toBeInTheDocument()
    expect(chip).toHaveAccessibleName('Gemessen: 3,004 m')
    expect(screen.queryByTestId('measure-hover')).toBeNull()
  })

  it('keeps a finished length drawn, its value standing beside the line instead of over it', () => {
    const { unmount } = layer(measured(), { annotations: [] })
    const shape = screen.getByTestId('measure-shape')
    expect(shape).not.toHaveAttribute('data-placing')
    expect(shape.querySelector('[data-part="line"]')).toHaveAttribute('points', '100,100 400,100')
    expect(screen.getAllByTestId('measure-point')).toHaveLength(2)
    const above = screen.getByTestId('measure-value')
    expect(above).toHaveStyle({ left: '250px', top: '92px' })
    expect(above).toHaveClass('-translate-y-full')
    unmount()

    layer(measured({ points: [[0.1, 0.1], [0.1, 0.4]] }), { annotations: [] })
    const beside = screen.getByTestId('measure-value')
    expect(beside).toHaveStyle({ left: '108px', top: '250px' })
    expect(beside).toHaveClass('translate-x-0')
  })

  it('writes the value into an ordinary Anmerkung on the line itself, not where its value stands, and lets the measurement go', () => {
    const tape = measured({ doubtful: true })
    const { review } = layer(tape, { annotations: [] })
    fireEvent.click(screen.getByTestId('measure-as-note'))
    expect(review.setDraft).toHaveBeenCalledWith({
      page: 1,
      shape: 'point',
      x: expect.closeTo(0.25, 6),
      y: expect.closeTo(0.1, 6),
      w: null,
      h: null,
      body: '≈ 3,004 m',
    })
    expect(tape.clear).toHaveBeenCalled()
    expect(tape.add).not.toHaveBeenCalled()
  })

  it('copies the value as it stands on the sheet and keeps the measurement', async () => {
    const user = userEvent.setup()
    const tape = measured({ doubtful: true })
    layer(tape, { annotations: [], canAnnotate: false })
    await user.click(screen.getByTestId('measure-copy'))
    expect(await navigator.clipboard.readText()).toBe('≈ 3,004 m')
    expect(screen.getByTestId('measure-copy')).toHaveAccessibleName('Kopiert')
    expect(tape.clear).not.toHaveBeenCalled()
  })

  it('discards the measurement with ✕, and offers no Anmerkung to someone who cannot write one', () => {
    const tape = measured()
    layer(tape, { annotations: [], canAnnotate: false })
    expect(screen.queryByTestId('measure-as-note')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Messung verwerfen' }))
    expect(tape.clear).toHaveBeenCalled()
  })

  it('draws nothing of the tape on a page it is not on', () => {
    layer(
      tapeWith({
        page: 2,
        points: [
          [0.1, 0.1],
          [0.4, 0.1],
        ],
        provisional: { value: 3, unit: 'm' },
      }),
      { annotations: [] }
    )
    expect(screen.queryByTestId('measure-in-hand')).toBeNull()
    expect(screen.queryByTestId('measure-provisional')).toBeNull()
  })
})

describe('the reading', () => {
  const lines = (reading: ShownReading, onSetScale?: () => void) =>
    render(<MeasureReadingLines reading={reading} onSetScale={onSetScale} />)

  it('gives a vector reading with its tolerance and the confirmed scale', () => {
    lines(READING)
    expect(screen.getByTestId('measure-reading-value')).toHaveTextContent('3,00 m ± 2 cm')
    expect(screen.getByTestId('measure-reading-basis')).toHaveTextContent(
      'Maßstab 1:100, bestätigt'
    )
  })

  it('offers to set the scale under an estimated one', async () => {
    const onSetScale = vi.fn()
    lines({ ...READING, provenance: 'vector_estimated', scaleRatio: null }, onSetScale)
    expect(screen.getByTestId('measure-reading-basis')).toHaveTextContent('Maßstab aus der Zeichnung gelesen, nicht bestätigt')
    await userEvent.click(screen.getByTestId('measure-set-scale'))
    expect(onSetScale).toHaveBeenCalled()
  })

  it('reads a printed figure without a tolerance, and never offers a scale for it', () => {
    const { rerender } = lines(
      { ...READING, provenance: 'printed_figure', printed: '3,00' },
      vi.fn()
    )
    expect(screen.getByTestId('measure-reading-value')).toHaveTextContent(/^3,00 m$/)
    expect(screen.getByTestId('measure-reading-basis')).toHaveTextContent(
      'Abgelesen von der Maßzahl 3,00'
    )
    expect(screen.queryByTestId('measure-set-scale')).toBeNull()
    rerender(
      <MeasureReadingLines reading={{ ...READING, provenance: 'printed_figure', printed: null }} />
    )
    expect(screen.getByTestId('measure-reading-basis')).toHaveTextContent(
      'Abgelesen von der gedruckten Maßzahl'
    )
  })
})

describe('a press on the sheet with Messen in hand', () => {
  it('gives the keys to the pages', () => {
    render(
      <div data-page-keys="" data-testid="pages" tabIndex={0}>
        <MeasureLayer review={{ annotations: [], selectedId: null, select: vi.fn(), canAnnotate: true, setDraft: vi.fn(), tape: tapeWith() }} page={1} focused size={SIZE} />
      </div>
    )
    fireEvent.pointerDown(screen.getByTestId('measure-capture-1'), { button: 0, pointerId: 1 })
    expect(screen.getByTestId('pages')).toHaveFocus()
  })
})

describe('the room beside the tape, and no count there', () => {
  const render = (ui: ReactElement) =>
    renderPlain(
      <I18nProvider initialLocale="en">
        {ui}
      </I18nProvider>
    )

  it('takes up the room with A, and Z no longer picks a count', () => {
    const setMode = vi.fn()
    const review = { tool: 'measure' as const, setTool: vi.fn(), tape: tapeWith({ setMode }) }
    expect(measureKey('a', review)).toBe(true)
    expect(measureKey('z', review)).toBe(false)
    expect(setMode.mock.calls).toEqual([['room']])
  })

  it('goes back to the tape when measuring opens after a count on the sheet', () => {
    const setMode = vi.fn()
    render(
      <MeasureStack
        review={{ tool: 'measure', setTool: vi.fn(), tape: tapeWith({ mode: 'count', page: 1, phase: 'measured', setMode }) }}
        page={1}
        touch={false}
        scale={<span />}
      />
    )
    expect(setMode).toHaveBeenCalledWith('drawn')
    expect(screen.queryByTestId('measure-mode-strip')).not.toBeInTheDocument()
  })
})
