import { totalYupOffset, type RenderFrameInfo } from '@ifc-lite/geometry/world-frame'

const frames = new WeakMap<object, RenderFrameInfo>()
const siteHeights = new WeakMap<object, number>()

/** The geometry stream reports the offsets that moved the model near the origin; a viewpoint needs them. */
export function noteGeometryEvent(renderer: object, event: object): void {
  const info =
    'coordinateInfo' in event ? (event.coordinateInfo as RenderFrameInfo | null | undefined) : null
  if (!info) return
  const siteZ = (info as { siteOrigin?: { z?: number } }).siteOrigin?.z
  if (typeof siteZ === 'number' && Number.isFinite(siteZ)) siteHeights.set(renderer, siteZ)
  frames.set(renderer, {
    originShift: info.originShift ?? null,
    wasmRtcOffset: info.wasmRtcOffset ?? null,
  })
}

export function copyFrame(from: object, to: object): void {
  for (const known of [frames, siteHeights] as WeakMap<object, unknown>[]) {
    if (known.has(from)) known.set(to, known.get(from))
    else known.delete(to)
  }
}

export function frameOf(renderer: object): RenderFrameInfo | null {
  return frames.get(renderer) ?? null
}

/** Where Elevation 0 sits in the render frame, as drawing-2d's `storeyCutElevation` places it. */
export function storeyBaseOf(renderer: object): number {
  const base = (siteHeights.get(renderer) ?? 0) - totalYupOffset(frameOf(renderer)).y
  return base === 0 ? 0 : base
}
