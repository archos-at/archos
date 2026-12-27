import type { Vec3 } from './viewpoint'

export const EYE_HEIGHT_METRES = 1.6
export const WALK_METRES_PER_SECOND = 1.4
export const RUN_FACTOR = 3
export const TURN_RADIANS_PER_SECOND = Math.PI / 2
export const WALK_FOV_RADIANS = Math.PI / 3
const LOOK_AHEAD_METRES = 1
const LOOK_RADIANS_PER_PIXEL = 0.004
const MAX_PITCH_RADIANS = (80 * Math.PI) / 180
const FLOOR_NORMAL_Y = 0.7

export interface Pose {
  position: Vec3
  target: Vec3
}

interface Heading {
  x: number
  z: number
}

export function floorAt(hit: { point: Vec3; normal: Vec3 } | null): Vec3 | null {
  if (!hit || !(hit.normal.y >= FLOOR_NORMAL_Y)) return null
  return { ...hit.point }
}

export function headingOf({ position, target }: Pose, up: Vec3 = { x: 0, y: 1, z: 0 }): Heading {
  const x = target.x - position.x
  const z = target.z - position.z
  const length = Math.hypot(x, z)
  if (length > 1e-6) return { x: x / length, z: z / length }
  const sign = target.y <= position.y ? 1 : -1
  const upLength = Math.hypot(up.x, up.z)
  return upLength > 1e-6 ? { x: (sign * up.x) / upLength, z: (sign * up.z) / upLength } : { x: 0, z: -1 }
}

/** Eye height above a floor point, looking level the way the camera came to it, or on along its heading from straight above. */
export function standingOn(floor: Vec3, from: Pose, up?: Vec3): Pose {
  const toward = { x: floor.x - from.position.x, z: floor.z - from.position.z }
  const length = Math.hypot(toward.x, toward.z)
  const heading = length > 0.3 ? { x: toward.x / length, z: toward.z / length } : headingOf(from, up)
  const position = { x: floor.x, y: floor.y + EYE_HEIGHT_METRES, z: floor.z }
  return { position, target: ahead(position, Math.atan2(heading.x, heading.z), 0) }
}

/** Turns the view about the eye: dragging moves the scene with the pointer, so a drag right turns left. */
export function lookedAround(pose: Pose, dxPixels: number, dyPixels: number): Pose {
  return turned(pose, dxPixels * LOOK_RADIANS_PER_PIXEL, dyPixels * LOOK_RADIANS_PER_PIXEL)
}

export function turned({ position, target }: Pose, yaw: number, pitch: number): Pose {
  const dx = target.x - position.x
  const dy = target.y - position.y
  const dz = target.z - position.z
  const length = Math.hypot(dx, dy, dz) || 1
  const nextPitch = Math.max(-MAX_PITCH_RADIANS, Math.min(MAX_PITCH_RADIANS, Math.asin(dy / length) + pitch))
  return { position, target: ahead(position, Math.atan2(dx, dz) + yaw, nextPitch) }
}

export function walked(pose: Pose, forward: number, right: number): Pose {
  const { x: hx, z: hz } = headingOf(pose)
  const dx = hx * forward - hz * right
  const dz = hz * forward + hx * right
  const shift = (point: Vec3): Vec3 => ({ x: point.x + dx, y: point.y, z: point.z + dz })
  return { position: shift(pose.position), target: shift(pose.target) }
}

function ahead(position: Vec3, yaw: number, pitch: number): Vec3 {
  return {
    x: position.x + LOOK_AHEAD_METRES * Math.cos(pitch) * Math.sin(yaw),
    y: position.y + LOOK_AHEAD_METRES * Math.sin(pitch),
    z: position.z + LOOK_AHEAD_METRES * Math.cos(pitch) * Math.cos(yaw),
  }
}

export interface WalkKeys {
  forward: number
  right: number
  turn: number
}

const FORWARD: Record<string, number> = { w: 1, arrowup: 1, s: -1, arrowdown: -1 }
const RIGHT: Record<string, number> = { d: 1, a: -1 }
const TURN: Record<string, number> = { arrowleft: 1, arrowright: -1 }

export function walksWith(key: string): boolean {
  const name = key.toLowerCase()
  return name in FORWARD || name in RIGHT || name in TURN
}

export function walkKeys(held: Iterable<string>): WalkKeys {
  const keys = { forward: 0, right: 0, turn: 0 }
  for (const key of held) {
    const name = key.toLowerCase()
    keys.forward += FORWARD[name] ?? 0
    keys.right += RIGHT[name] ?? 0
    keys.turn += TURN[name] ?? 0
  }
  return {
    forward: Math.sign(keys.forward),
    right: Math.sign(keys.right),
    turn: Math.sign(keys.turn),
  }
}

export function walkFrame(pose: Pose, keys: WalkKeys, seconds: number, run: boolean): Pose {
  const step = WALK_METRES_PER_SECOND * (run ? RUN_FACTOR : 1) * Math.min(seconds, 0.1)
  const diagonal = keys.forward !== 0 && keys.right !== 0 ? Math.SQRT1_2 : 1
  const facing = keys.turn === 0 ? pose : turned(pose, keys.turn * TURN_RADIANS_PER_SECOND * Math.min(seconds, 0.1), 0)
  return walked(facing, keys.forward * step * diagonal, keys.right * step * diagonal)
}
