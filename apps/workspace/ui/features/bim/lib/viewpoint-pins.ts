import { renderPoint, type Vec3 } from './viewpoint'
import type { ViewerPin } from './viewpoint-bridge'
import type { RenderFrameInfo } from '@ifc-lite/geometry/world-frame'

/** World point (render frame) to canvas CSS pixels, or null when behind the camera. */
export type PinProjector = (point: Vec3) => { x: number; y: number } | null

interface Box {
  min: Vec3
  max: Vec3
}

export function unionBox(boxes: readonly (Box | null)[]): Box | null {
  const present = boxes.filter((box): box is Box => box !== null)
  if (present.length === 0) return null
  const min = { x: Infinity, y: Infinity, z: Infinity }
  const max = { x: -Infinity, y: -Infinity, z: -Infinity }
  for (const box of present) {
    min.x = Math.min(min.x, box.min.x)
    min.y = Math.min(min.y, box.min.y)
    min.z = Math.min(min.z, box.min.z)
    max.x = Math.max(max.x, box.max.x)
    max.y = Math.max(max.y, box.max.y)
    max.z = Math.max(max.z, box.max.z)
  }
  return { min, max }
}

/** The centre of the union of these boxes, or null for none: where a pin stands on a set of elements. */
export function unionCentre(boxes: readonly Box[]): Vec3 | null {
  const box = unionBox(boxes)
  return box ? { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 } : null
}

export function pinPoints(
  pins: readonly ViewerPin[],
  frame: RenderFrameInfo | null,
  boxOf: (globalId: string) => Box | null
): Map<string, Vec3> {
  const out = new Map<string, Vec3>()
  for (const pin of pins) {
    if (pin.world) {
      out.set(pin.id, renderPoint(pin.world, frame))
      continue
    }
    const boxes = pin.globalIds.map(boxOf).filter((box): box is Box => box !== null)
    const centre = unionCentre(boxes)
    if (centre) out.set(pin.id, centre)
  }
  return out
}

const round = (value: number): number => Math.round(value * 10) / 10

/** Hidden off screen rather than clamped to an edge: a pin at the rim would point at nothing. */
export function placePins(
  layer: HTMLElement,
  points: ReadonlyMap<string, Vec3>,
  project: PinProjector,
  size: { width: number; height: number }
): void {
  for (const node of Array.from(layer.children)) {
    if (!(node instanceof HTMLElement)) continue
    const point = node.dataset.pinId ? points.get(node.dataset.pinId) : undefined
    const screen = point ? project(point) : null
    const inside =
      screen !== null &&
      screen.x >= 0 &&
      screen.y >= 0 &&
      screen.x <= size.width &&
      screen.y <= size.height
    if (!screen || !inside) {
      node.style.visibility = 'hidden'
      continue
    }
    node.style.visibility = 'visible'
    node.style.transform = `translate(${round(screen.x)}px, ${round(screen.y)}px)`
  }
}

const frameListeners = new WeakMap<
  object,
  (project: PinProjector, size: { width: number; height: number }) => void
>()

export function onFrameOf(
  canvas: object,
  listener: (project: PinProjector, size: { width: number; height: number }) => void
): () => void {
  frameListeners.set(canvas, listener)
  return () => {
    if (frameListeners.get(canvas) === listener) frameListeners.delete(canvas)
  }
}

export function notifyFrame(
  canvas: object,
  project: PinProjector,
  size: { width: number; height: number }
): void {
  frameListeners.get(canvas)?.(project, size)
}
