/** A 20px-high marker pill plus this above and below is a 44px target (WCAG 2.5.5), and the nearest pill takes a tap two reaches share; the phone gate reads it off `data-tap-reach`. */
export const NEAREST_MARKER_REACH_PX = 13

export interface MarkerBox {
  left: number
  right: number
  top: number
  bottom: number
}

export const distanceToBox = (x: number, y: number, box: MarkerBox): number => {
  const dx = Math.max(box.left - x, 0, x - box.right)
  const dy = Math.max(box.top - y, 0, y - box.bottom)
  return Math.hypot(dx, dy)
}

export const nearestMarkerIndex = (
  x: number,
  y: number,
  boxes: readonly MarkerBox[],
  reach: number = NEAREST_MARKER_REACH_PX
): number => {
  let best = -1
  let bestDistance = Number.POSITIVE_INFINITY
  boxes.forEach((box, index) => {
    const distance = distanceToBox(x, y, box)
    if (distance <= reach && distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}
