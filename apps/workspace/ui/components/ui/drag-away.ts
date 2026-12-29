import type { TouchEvent as ReactTouchEvent } from 'react'

import { asWebAnimation, motionBase, prefersReducedMotion } from '@/components/motion'
import { pullDismisses } from './sheet-pull'

export type DragAwayDirection = 'down' | 'left'

const AXIS_LOCK_PX = 8
const FLICK_WINDOW_MS = 80
const OWNS_ITS_DRAG = 'input, textarea, select, [contenteditable="true"], [role="slider"], [data-owns-drag]'

function scrolledAway(target: Element, panel: HTMLElement): boolean {
  for (let node: Element | null = target; node; node = node === panel ? null : node.parentElement) {
    if (node.scrollTop > 0) return true
  }
  return false
}

/** Lets a finger push an overlay off the screen the way it came; short of that, the panel returns to its place. The finger may be on the scrim beside it. */
export function dragAway(
  event: ReactTouchEvent<HTMLElement>,
  direction: DragAwayDirection,
  dismiss: () => void,
  panel: HTMLElement | null = event.currentTarget
): void {
  const surface = event.currentTarget
  const target = event.target
  if (!panel || event.touches.length !== 1 || !(target instanceof Element) || !surface.contains(target)) return
  if (target.closest(OWNS_ITS_DRAG)) return
  if (direction === 'down' && scrolledAway(target, surface)) return

  const start = event.touches[0]
  const along = (touch: { clientX: number; clientY: number }): number =>
    direction === 'down' ? touch.clientY - start.clientY : start.clientX - touch.clientX
  const across = (touch: { clientX: number; clientY: number }): number =>
    Math.abs(direction === 'down' ? touch.clientX - start.clientX : touch.clientY - start.clientY)

  let dragging = false
  let offset = 0
  let last = { at: event.timeStamp, offset: 0 }
  let velocity = 0

  const stop = (): void => {
    surface.removeEventListener('touchmove', move)
    surface.removeEventListener('touchend', end)
    surface.removeEventListener('touchcancel', cancel)
  }
  const settle = (): void => {
    const from = panel.style.transform
    panel.style.transform = ''
    if (from && !prefersReducedMotion()) {
      panel.animate?.([{ transform: from }, { transform: 'none' }], asWebAnimation(motionBase))
    }
  }
  const move = (moved: TouchEvent): void => {
    if (moved.touches.length !== 1) return cancel()
    const touch = moved.touches[0]
    const distance = along(touch)
    if (!dragging) {
      if (Math.max(Math.abs(distance), across(touch)) < AXIS_LOCK_PX) return
      if (distance <= 0 || across(touch) > distance) return stop()
      dragging = true
    }
    if (moved.cancelable) moved.preventDefault()
    offset = Math.max(0, distance)
    const elapsed = moved.timeStamp - last.at
    if (elapsed > 0) velocity = ((offset - last.offset) / elapsed) * 1000
    last = { at: moved.timeStamp, offset }
    panel.style.transform = direction === 'down' ? `translateY(${offset}px)` : `translateX(${-offset}px)`
  }
  const end = (ended: TouchEvent): void => {
    stop()
    if (!dragging) return
    if (ended.cancelable) ended.preventDefault()
    if (!pullDismisses(offset, ended.timeStamp - last.at > FLICK_WINDOW_MS ? 0 : velocity)) return settle()
    dismiss()
    requestAnimationFrame(() => {
      if (panel.isConnected && panel.dataset.state === 'open') settle()
    })
  }
  const cancel = (): void => {
    stop()
    if (dragging) settle()
  }
  surface.addEventListener('touchmove', move, { passive: false })
  surface.addEventListener('touchend', end)
  surface.addEventListener('touchcancel', cancel)
}
