import type { RenderFrameInfo } from '@ifc-lite/geometry/world-frame'

const frames = new WeakMap<object, RenderFrameInfo>()

/** The geometry stream reports the offsets that moved the model near the origin; a viewpoint needs them. */
export function noteGeometryEvent(renderer: object, event: object): void {
  const info =
    'coordinateInfo' in event ? (event.coordinateInfo as RenderFrameInfo | null | undefined) : null
  if (!info) return
  frames.set(renderer, {
    originShift: info.originShift ?? null,
    wasmRtcOffset: info.wasmRtcOffset ?? null,
  })
}

export function frameOf(renderer: object): RenderFrameInfo | null {
  return frames.get(renderer) ?? null
}
