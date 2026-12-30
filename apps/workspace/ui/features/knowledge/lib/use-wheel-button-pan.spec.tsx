import { fireEvent, render, screen } from '@testing-library/react'
import { useRef, type JSX } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useWheelButtonPan } from './use-wheel-button-pan'

function Sheet({ onDraw, onFollow }: { onDraw?: () => void; onFollow?: () => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useWheelButtonPan(ref, true)
  return (
    <div ref={ref} data-testid="sheet">
      <div data-testid="tool" onPointerDown={(event) => event.button === 0 && onDraw?.()} onAuxClick={onFollow} />
    </div>
  )
}

const drag = (button: number, by: { x: number; y: number }): HTMLElement => {
  const sheet = screen.getByTestId('sheet')
  const tool = screen.getByTestId('tool')
  sheet.scrollLeft = 300
  sheet.scrollTop = 200
  const mouse = { pointerId: 1, pointerType: 'mouse', button }
  fireEvent.pointerDown(tool, { ...mouse, clientX: 100, clientY: 100 })
  fireEvent.pointerMove(window, { ...mouse, clientX: 100 + by.x, clientY: 100 + by.y })
  return sheet
}
const letGo = (): void => {
  fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', button: 1 })
  fireEvent(screen.getByTestId('tool'), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
}

describe('useWheelButtonPan', () => {
  it('moves the sheet with the pointer, past a tool that holds the left button', () => {
    const onDraw = vi.fn()
    render(<Sheet onDraw={onDraw} />)
    const sheet = drag(1, { x: -40, y: 25 })
    expect([sheet.scrollLeft, sheet.scrollTop]).toEqual([340, 175])
    expect(sheet.dataset.panning).toBe('true')
    letGo()
    expect(sheet.dataset.panning).toBeUndefined()
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 })
    expect(sheet.scrollLeft).toBe(340)
    expect(onDraw).not.toHaveBeenCalled()
  })

  it('leaves the left button to the tool', () => {
    render(<Sheet />)
    expect(drag(0, { x: -40, y: 25 }).scrollLeft).toBe(300)
  })

  it('follows a link on a press that stayed put, not at the end of a drag', () => {
    const onFollow = vi.fn()
    render(<Sheet onFollow={onFollow} />)
    drag(1, { x: -40, y: 0 })
    letGo()
    expect(onFollow).not.toHaveBeenCalled()
    drag(1, { x: 1, y: 1 })
    letGo()
    expect(onFollow).toHaveBeenCalledOnce()
  })
})
