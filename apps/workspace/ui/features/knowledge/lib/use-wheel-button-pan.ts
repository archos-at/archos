'use client'

import type { RefObject } from 'react'
import { useEffect } from 'react'

const WHEEL_BUTTON = 1
const DRAG_PX = 4

/** Dragging with the wheel button held moves the sheet, whatever tool the left button holds. */
export function useWheelButtonPan(frameRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const frame = frameRef.current
    if (!frame || !enabled) return
    let pan: { pointerId: number; x: number; y: number; left: number; top: number; moved: boolean } | null = null
    let dragged = false

    const onDown = (event: PointerEvent): void => {
      dragged = false
      if (event.pointerType !== 'mouse' || event.button !== WHEEL_BUTTON) return
      pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop, moved: false }
    }
    const onMove = (event: PointerEvent): void => {
      if (!pan || event.pointerId !== pan.pointerId) return
      const dx = event.clientX - pan.x
      const dy = event.clientY - pan.y
      if (!pan.moved && Math.hypot(dx, dy) < DRAG_PX) return
      pan.moved = true
      frame.dataset.panning = 'true'
      frame.scrollLeft = pan.left - dx
      frame.scrollTop = pan.top - dy
    }
    const onEnd = (event: PointerEvent): void => {
      if (!pan || event.pointerId !== pan.pointerId) return
      dragged = pan.moved
      pan = null
      delete frame.dataset.panning
    }
    /** Windows would start its own scrolling with this button. */
    const onMouseDown = (event: MouseEvent): void => {
      if (event.button === WHEEL_BUTTON) event.preventDefault()
    }
    /** A drag that ends on a link does not open it. */
    const onAuxClick = (event: MouseEvent): void => {
      if (event.button !== WHEEL_BUTTON || !dragged) return
      dragged = false
      event.preventDefault()
      event.stopPropagation()
    }

    frame.addEventListener('pointerdown', onDown, { capture: true })
    frame.addEventListener('mousedown', onMouseDown, { capture: true })
    frame.addEventListener('auxclick', onAuxClick, { capture: true })
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    return () => {
      frame.removeEventListener('pointerdown', onDown, { capture: true })
      frame.removeEventListener('mousedown', onMouseDown, { capture: true })
      frame.removeEventListener('auxclick', onAuxClick, { capture: true })
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      delete frame.dataset.panning
    }
  }, [frameRef, enabled])
}
