import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { SheetStage } from './sheet-stage'
import { WHOLE_SHEET, type Zoom } from './zoom'

function Stage({ told, onBareTap, from = WHOLE_SHEET }: { from?: Zoom; told: (zoom: Zoom) => void; onBareTap?: () => void }) {
  const frame = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(from)
  const keep = (next: Zoom) => {
    told(next)
    setZoom(next)
  }
  return (
    <SheetStage frame={frame} zoom={zoom} onZoom={keep} onBareTap={onBareTap} testId="stage">
      <button type="button" />
    </SheetStage>
  )
}

const finger = (pointerId: number, clientX: number) => ({ pointerId, clientX, clientY: 50, button: 0 })

function laidOut() {
  const stage = screen.getByTestId('stage')
  stage.setPointerCapture = vi.fn()
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))
  return stage
}

describe('a sheet in the hand', () => {
  it('grows under two fingers around the spot between them, and is no tap afterwards', () => {
    const told = vi.fn()
    const onBareTap = vi.fn()
    render(<Stage told={told} onBareTap={onBareTap} />)
    const stage = laidOut()
    fireEvent.pointerDown(stage, finger(1, 40))
    fireEvent.pointerDown(stage, finger(2, 60))
    fireEvent.pointerMove(stage, finger(1, 30))
    fireEvent.pointerMove(stage, finger(2, 70))
    fireEvent.pointerUp(stage, finger(1, 30))
    fireEvent.pointerUp(stage, finger(2, 70))
    fireEvent.click(stage, { clientX: 40, clientY: 50 })
    expect(told.mock.lastCall?.[0].scale).toBeCloseTo(2)
    expect(told.mock.lastCall?.[0].x).toBeCloseTo(0.5)
    expect(onBareTap).not.toHaveBeenCalled()
  })

  it('leaves the whole sheet where it is under one finger, so the chat scrolls', () => {
    const told = vi.fn()
    render(<Stage told={told} />)
    const stage = laidOut()
    fireEvent.pointerDown(stage, finger(1, 40))
    fireEvent.pointerMove(stage, finger(1, 70))
    expect(told).not.toHaveBeenCalled()
  })

  it('moves with a finger that sets out on one of its buttons, once it is closer than the whole', () => {
    const told = vi.fn()
    render(<Stage told={told} from={{ scale: 2, x: 0.5, y: 0.5 }} />)
    const stage = laidOut()
    fireEvent.pointerDown(screen.getByRole('button'), finger(1, 50))
    fireEvent.pointerMove(stage, finger(1, 52))
    expect(told).not.toHaveBeenCalled()
    fireEvent.pointerMove(stage, finger(1, 70))
    expect(told).toHaveBeenLastCalledWith({ scale: 2, x: 0.3, y: 0.5 })
  })
})
