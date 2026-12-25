import type { CompareBox } from './revision-compare-types'

const share = (value: number): number => Math.min(1, Math.max(0, value))

/** Where a place of the newer page lies on the older one, both in shares of their page; the same place when nothing is known of how they lie. */
export function placeOnOlder(box: CompareBox, alignment: readonly number[] | null | undefined): CompareBox {
  if (!alignment || alignment.length !== 6) return box
  const [a, b, c, d, e, f] = alignment
  const determinant = a * d - b * c
  if (Math.abs(determinant) < 1e-9) return box
  const corners = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x, box.y + box.h],
    [box.x + box.w, box.y + box.h],
  ].map(([x, y]) => ({ x: share((d * (x - e) - c * (y - f)) / determinant), y: share((a * (y - f) - b * (x - e)) / determinant) }))
  const left = Math.min(...corners.map(({ x }) => x))
  const top = Math.min(...corners.map(({ y }) => y))
  return {
    x: left,
    y: top,
    w: Math.max(...corners.map(({ x }) => x)) - left,
    h: Math.max(...corners.map(({ y }) => y)) - top,
  }
}
