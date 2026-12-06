type PagePoint = readonly [number, number]

export const STAMP_LINE_SHARE = 0.014
export const CHIP_GAP_SHARE = 0.006

export function roomChipAt(points: readonly PagePoint[], stampAt: PagePoint, stampLines: number): PagePoint {
  const bottom = Math.max(...points.map(([, y]) => y))
  const below = stampAt[1] + (stampLines * STAMP_LINE_SHARE) / 2 + CHIP_GAP_SHARE
  return [stampAt[0], Math.min(below, bottom - CHIP_GAP_SHARE)]
}
