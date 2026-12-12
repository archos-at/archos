export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface TipPlace {
  /** How far the tip moves sideways, in screen pixels: left where it ran past the right edge. */
  dx: number
  above: boolean
}

export const TIP_MARGIN_PX = 8

/** Where a tip hung at a pin's lower right corner stands so that what clips it does not cut it. */
export function tipInside(tip: Box, bounds: Box, margin = TIP_MARGIN_PX): TipPlace {
  const over = tip.right - (bounds.right - margin)
  const room = Math.max(0, tip.left - (bounds.left + margin))
  return {
    dx: over > 0 ? -Math.min(over, room) : 0,
    above: tip.bottom > bounds.bottom - margin,
  }
}

/** The nearest box that cuts what overflows it, or the window. */
export function clipOf(node: HTMLElement): Box {
  for (let at = node.parentElement; at; at = at.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(at)
    if (overflowX !== 'visible' || overflowY !== 'visible') return at.getBoundingClientRect()
  }
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
}
