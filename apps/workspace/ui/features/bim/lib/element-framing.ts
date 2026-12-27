import type { WorldBox } from '@/lib/annotations/view-frame'
import type { BimViewerElement } from './model-index'

import type { Vec3 } from './viewpoint'

export const PICKED_ELEMENT_PADDING = 3.5
const WHOLE_PADDING = 1.25
const ROOM_PADDING = 2.2
const ROOM_SHARE = 0.68
const LOWEST_LOOK_DOWN = (50 * Math.PI) / 180
const STEEPEST_LOOK_DOWN = (85 * Math.PI) / 180
const OVERVIEW_FROM = { x: 0.6, y: 0.5, z: 0.6 }
const OVERVIEW_MARGIN = 1.15
const ALIGNMENT_ASPECT = 50
const ALIGNMENT_LONGEST_METRES = 100

const radiusOf = (box: WorldBox): number => Math.max(0.05, Math.hypot(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) / 2)

/** What to look at to see a picked element: itself with its surroundings, or the whole building once those would be as large. */
export function sceneAround(box: WorldBox, whole: WorldBox | null): { box: WorldBox; padding: number } {
  if (!whole) return { box, padding: PICKED_ELEMENT_PADDING }
  const building = radiusOf(whole) * WHOLE_PADDING
  const size = radiusOf(box)
  if (size * ROOM_PADDING > building) return { box: whole, padding: WHOLE_PADDING }
  return { box, padding: Math.max(ROOM_PADDING, Math.min(PICKED_ELEMENT_PADDING, (building * ROOM_SHARE) / size)) }
}

export function lookingDownOnto(
  box: WorldBox,
  from: { position: Vec3; target: Vec3 },
  fovRadians: number,
  aspect: number,
  padding = PICKED_ELEMENT_PADDING
): { position: Vec3; target: Vec3 } {
  const target = {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  }
  const radius = radiusOf(box)
  const look = {
    x: from.target.x - from.position.x,
    y: from.target.y - from.position.y,
    z: from.target.z - from.position.z,
  }
  const level = Math.hypot(look.x, look.z)
  const heading = level > 1e-6 ? { x: look.x / level, z: look.z / level } : { x: 0, z: -1 }
  const down = Math.min(STEEPEST_LOOK_DOWN, Math.max(LOWEST_LOOK_DOWN, Math.atan2(-look.y, level)))
  const halfAngle = Math.min(fovRadians / 2, Math.atan(Math.tan(fovRadians / 2) * aspect))
  const distance = (radius * padding) / Math.sin(halfAngle)
  return {
    position: {
      x: target.x - heading.x * Math.cos(down) * distance,
      y: target.y + Math.sin(down) * distance,
      z: target.z - heading.z * Math.cos(down) * distance,
    },
    target,
  }
}

/** A road or a railway, long and thin, which the renderer's own fit looks along instead of over. */
export function isAlignment(box: WorldBox): boolean {
  const sizes = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z]
  const longest = Math.max(...sizes)
  return longest >= ALIGNMENT_LONGEST_METRES && longest / Math.max(Math.min(...sizes), longest * 1e-6) > ALIGNMENT_ASPECT
}

/** The south-east overview of a building, close enough that the sphere around it fills the narrower field with a small margin. */
export function overviewOnto(box: WorldBox, fovRadians: number, aspect: number): { position: Vec3; target: Vec3 } {
  const target = {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  }
  const radius = radiusOf(box)
  const halfAngle = Math.min(fovRadians / 2, Math.atan(Math.tan(fovRadians / 2) * aspect))
  const distance = (radius * OVERVIEW_MARGIN) / Math.sin(halfAngle)
  const length = Math.hypot(OVERVIEW_FROM.x, OVERVIEW_FROM.y, OVERVIEW_FROM.z)
  return {
    position: {
      x: target.x + (OVERVIEW_FROM.x / length) * distance,
      y: target.y + (OVERVIEW_FROM.y / length) * distance,
      z: target.z + (OVERVIEW_FROM.z / length) * distance,
    },
    target,
  }
}

const STANDS_AS_BUILDING = new Set(['IfcWall', 'IfcWallStandardCase', 'IfcColumn', 'IfcDoor', 'IfcWindow', 'IfcRoof', 'IfcCurtainWall'])

export function buildingAmong(elements: readonly BimViewerElement[], shown: ReadonlySet<number> | null): ReadonlySet<number> | null {
  return buildingDrawn(elements.filter(({ expressId }) => shown?.has(expressId) ?? true)) ?? shown
}

export function buildingDrawn(bodies: readonly { ifcType?: string; expressId: number }[]): ReadonlySet<number> | null {
  const building = bodies.filter(({ ifcType }) => ifcType !== undefined && STANDS_AS_BUILDING.has(ifcType))
  return building.length > 0 ? new Set(building.map(({ expressId }) => expressId)) : null
}
