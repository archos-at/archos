import type { Vec3, ViewpointCamera } from './viewpoint-wire'

export type PerspectiveCamera = Extract<ViewpointCamera, { type: 'perspective' }>

export interface WorldBox {
  min: Vec3
  max: Vec3
}

/** The viewer's own field of view and Frame Selection slack: `@ifc-lite/renderer` DEFAULT_FOV and FRAME_PADDING_MULTIPLIER. */
export const FRAME_FIELD_OF_VIEW_DEGREES = 45
export const FRAME_PADDING = 1.2
export const SQUARE_FITS_EVERY_LANDSCAPE_SCREEN = 1
const SMALLEST_FRAMED_HALF_EXTENT_METRES = 0.5

const FROM_SOUTH_WEST_AND_ABOVE: Vec3 = unit({ x: 1, y: 1, z: -0.8 })
const WORLD_UP: Vec3 = { x: 0, y: 0, z: 1 }

function unit(v: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z)
  return { x: v.x / length, y: v.y / length, z: v.z / length }
}
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const clean = (n: number): number => n + 0

export function unionBox<B extends WorldBox>(boxes: readonly (B | null | undefined)[]): WorldBox | null {
  const present = boxes.filter((box): box is B => box != null)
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

/** A box in IFC world metres (X east, Y north, Z up) to the camera a view of it opens with; the server stores it and the viewer runs it for a view that has none. */
export function frameBox(box: WorldBox, aspectRatio: number = SQUARE_FITS_EVERY_LANDSCAPE_SCREEN): PerspectiveCamera {
  const center = { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 }
  const half = {
    x: Math.max((box.max.x - box.min.x) / 2, SMALLEST_FRAMED_HALF_EXTENT_METRES),
    y: Math.max((box.max.y - box.min.y) / 2, SMALLEST_FRAMED_HALF_EXTENT_METRES),
    z: Math.max((box.max.z - box.min.z) / 2, SMALLEST_FRAMED_HALF_EXTENT_METRES),
  }
  const forward = FROM_SOUTH_WEST_AND_ABOVE
  const right = unit(cross(forward, WORLD_UP))
  const up = cross(right, forward)
  const aspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : SQUARE_FITS_EVERY_LANDSCAPE_SCREEN
  const tanV = Math.tan((FRAME_FIELD_OF_VIEW_DEGREES * Math.PI) / 360)
  const tanH = tanV * aspect
  let distance = 0
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const corner = { x: sx * half.x, y: sy * half.y, z: sz * half.z }
        const depth = dot(corner, forward)
        distance = Math.max(distance, Math.abs(dot(corner, right)) / tanH - depth, Math.abs(dot(corner, up)) / tanV - depth)
      }
    }
  }
  distance *= FRAME_PADDING
  return {
    type: 'perspective',
    position: {
      x: clean(center.x - forward.x * distance),
      y: clean(center.y - forward.y * distance),
      z: clean(center.z - forward.z * distance),
    },
    direction: { x: clean(forward.x), y: clean(forward.y), z: clean(forward.z) },
    up: { x: clean(up.x), y: clean(up.y), z: clean(up.z) },
    fieldOfView: FRAME_FIELD_OF_VIEW_DEGREES,
    aspectRatio: Math.min(10, Math.max(0.1, aspect)),
  }
}

export function showsBox(camera: ViewpointCamera, box: WorldBox): boolean {
  if (camera.type !== 'perspective') return false
  const forward = unit(camera.direction)
  const right = unit(cross(forward, camera.up))
  const up = cross(right, forward)
  const tanV = Math.tan((camera.fieldOfView * Math.PI) / 360)
  const tanH = tanV * camera.aspectRatio
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const offset = { x: x - camera.position.x, y: y - camera.position.y, z: z - camera.position.z }
        const depth = dot(offset, forward)
        if (depth <= 0) return false
        if (Math.abs(dot(offset, right)) > tanH * depth + 1e-9 || Math.abs(dot(offset, up)) > tanV * depth + 1e-9) return false
      }
    }
  }
  return true
}
