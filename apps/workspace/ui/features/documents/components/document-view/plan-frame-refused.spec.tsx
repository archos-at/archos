import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { dropAskFrame, type FramedRegion } from '@/features/chat/ask-frame'
import { capturePosthog } from '@/lib/analytics/posthog'
import { PlanFrameLayer, usePlanFrame, type PlanFrame } from './plan-frame'
import { PlanTools } from './plan-tools'

vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
}))

const OLDER = 'Asking works on the current revision'
const SHEET = { left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => ({}) }
const REVIEW = { tool: 'select', draft: null, canAnnotate: false, setDraft: vi.fn(), setTool: vi.fn() } as never

const drawn: { frame: PlanFrame | null } = { frame: null }
function Plan({ askRefusal, onAsk }: { askRefusal: string | null; onAsk: (region: FramedRegion) => void }) {
  const frame = usePlanFrame({
    documentId: 'doc-1',
    review: REVIEW,
    interactive: true,
    canAsk: true,
    askRefusal,
    asked: null,
    layout: { placement: 'beside', device: 'pointer' },
    onAsk,
  })
  useEffect(() => {
    drawn.frame = frame
  })
  return (
    <div>
      <div>
        <PlanFrameLayer page={1} frame={frame} drawing />
      </div>
    </div>
  )
}

function drawFrame(from: [number, number], to: [number, number]) {
  const sheet = screen.getByTestId('plan-frame-layer-1').parentElement?.parentElement
  if (!sheet) throw new Error('the frame layer sits on no page')
  fireEvent.pointerDown(sheet, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: from[0], clientY: from[1] })
  fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: to[0], clientY: to[1] })
  fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: to[0], clientY: to[1] })
}

const asked = () => vi.mocked(capturePosthog).mock.calls.filter(([event, facts]) => event === 'document_frame_drawn' && facts?.outcome === 'asked')

beforeEach(() => {
  drawn.frame = null
  dropAskFrame()
  vi.mocked(capturePosthog).mockClear()
  const rect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
    return this.dataset.testid?.startsWith('plan-frame-layer') ? (SHEET as DOMRect) : rect.call(this)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('a frame drawn on an older Fassung', () => {
  it('says asking works on the current one in place of „Ask", and neither a press nor Enter sends it', () => {
    const onAsk = vi.fn()
    render(<Plan askRefusal={OLDER} onAsk={onAsk} />)
    drawFrame([100, 200], [400, 300])

    const offer = screen.getByTestId('plan-frame-offer')
    expect(within(offer).getByTestId('plan-frame-ask-refused')).toHaveTextContent(OLDER)
    expect(within(offer).queryByRole('button', { name: 'Ask' })).toBeNull()

    let consumed = true
    act(() => {
      consumed = drawn.frame!.frameKey('Enter')
    })
    expect(consumed).toBe(false)
    act(() => drawn.frame!.ask({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }, 'word'))
    expect(onAsk).not.toHaveBeenCalled()
    expect(asked()).toEqual([])
  })

  it('on the current Fassung offers „Ask", and Enter asks about the frame', () => {
    const onAsk = vi.fn()
    render(<Plan askRefusal={null} onAsk={onAsk} />)
    drawFrame([100, 200], [400, 300])

    expect(within(screen.getByTestId('plan-frame-offer')).getByRole('button', { name: 'Ask' })).toBeInTheDocument()
    expect(screen.queryByTestId('plan-frame-ask-refused')).toBeNull()
    let consumed = false
    act(() => {
      consumed = drawn.frame!.frameKey('Enter')
    })
    expect(consumed).toBe(true)
    expect(onAsk).toHaveBeenCalledExactlyOnceWith({ page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 })
  })
})

describe('„Ask" in the bar on an older Fassung', () => {
  it('stays in the bar, takes no press, and says why', async () => {
    const onArm = vi.fn()
    render(<PlanTools offered={new Set(['ask'])} inHand={null} onArm={onArm} refused={{ ask: OLDER }} />)
    const word = screen.getByTestId('plan-tool-ask')
    expect(word).toHaveAttribute('aria-disabled', 'true')

    fireEvent.click(word)
    expect(await screen.findByTestId('plan-tool-ask-refused')).toHaveTextContent(OLDER)
    expect(onArm).not.toHaveBeenCalled()
  })
})
