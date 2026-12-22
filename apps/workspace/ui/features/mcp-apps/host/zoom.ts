import type { PageBox } from './page-excerpt'

export interface Zoom {
  scale: number
  x: number
  y: number
}

export const WHOLE_SHEET: Zoom = { scale: 1, x: 0, y: 0 }

const LARGEST_ZOOM = 6
const SHARE_OF_FRAME = 0.45

const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The zoom that puts a change in the middle of the frame, as shares of the sheet moved up and left. */
export function zoomOnto({ x, y, w, h }: PageBox): Zoom {
  const scale = between(SHARE_OF_FRAME / Math.max(w, h), 1, LARGEST_ZOOM)
  const most = scale - 1
  return {
    scale,
    x: between((x + w / 2) * scale - 0.5, 0, most),
    y: between((y + h / 2) * scale - 0.5, 0, most),
  }
}

const placed = (scale: number, x: number, y: number): Zoom => {
  const held = between(scale, 1, LARGEST_ZOOM)
  return { scale: held, x: between(x, 0, held - 1), y: between(y, 0, held - 1) }
}

/** The same sheet at another scale, with the point under (`atX`, `atY`) of the frame staying where it is. */
export function zoomAround({ scale, x, y }: Zoom, next: number, atX = 0.5, atY = 0.5): Zoom {
  const grown = between(next, 1, LARGEST_ZOOM) / scale
  return placed(next, (x + atX) * grown - atX, (y + atY) * grown - atY)
}

export const zoomMoved = ({ scale, x, y }: Zoom, byX: number, byY: number): Zoom => placed(scale, x + byX, y + byY)
