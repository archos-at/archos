import type { MouseEvent } from 'react'
import { NEAREST_MARKER_REACH_PX, nearestMarkerIndex } from '../lib/nearest-marker'

const PRESSABLE_SELECTOR =
  'a[href], button, summary, input, textarea, select, label, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"], [data-no-citation-tap]'

const MARKER_SELECTOR = 'button[data-citation-marker]'

/** The marker a finger meant that came down beside it: the nearest one within reach, unless the finger hit something else to press. */
export function citationMarkerBeside(frame: HTMLElement, { target, clientX, clientY }: Pick<globalThis.MouseEvent, 'target' | 'clientX' | 'clientY'>): HTMLButtonElement | null {
  if (typeof window.matchMedia !== 'function' || !window.matchMedia('(pointer: coarse)').matches) return null
  if (!(target instanceof Element) || !frame.contains(target) || target.closest(PRESSABLE_SELECTOR)) return null
  const markers = Array.from(frame.querySelectorAll<HTMLButtonElement>(MARKER_SELECTOR))
  const index = nearestMarkerIndex(
    clientX,
    clientY,
    markers.map((marker) => marker.getBoundingClientRect())
  )
  return markers[index] ?? null
}

const handleNearestCitationTap = (event: MouseEvent<HTMLElement>): void => {
  if (event.defaultPrevented || window.getSelection()?.toString()) return
  citationMarkerBeside(event.currentTarget, event)?.click()
}

/** Spread on the frame that holds the markers: a tap beside one opens it, and the reach is declared where a measurement can see it. */
export const nearestCitationTapFrame = { onClick: handleNearestCitationTap, 'data-tap-reach': NEAREST_MARKER_REACH_PX } as const
