import type { Vec3 } from './viewpoint'

export interface CameraPose {
  position: Vec3
  target: Vec3
  up: Vec3
}

export interface CameraFrame extends CameraPose {
  /** Screen pixels a metre at the target spans across the screen; null when the camera cannot say. */
  pixelsPerMetre: number | null
  project?: (point: Vec3) => { x: number; y: number } | null
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
function normalize(v: Vec3): Vec3 | null {
  const length = Math.hypot(v.x, v.y, v.z)
  return Number.isFinite(length) && length > 1e-9 ? { x: v.x / length, y: v.y / length, z: v.z / length } : null
}

/** A world direction in CSS screen axes: x right, y down, z toward the viewer; null for a pose without a direction. */
export function screenAxes(pose: CameraPose): ((v: Vec3) => Vec3) | null {
  const forward = normalize(sub(pose.target, pose.position))
  if (!forward) return null
  const right = normalize(cross(forward, pose.up))
  if (!right) return null
  const up = cross(right, forward)
  return (v) => ({ x: dot(v, right), y: -dot(v, up), z: -dot(v, forward) })
}

/** How many screen pixels one metre sideways at the camera's target spans. */
export function pixelsPerMetre(
  pose: CameraPose,
  project: (point: Vec3) => { x: number; y: number } | null
): number | null {
  const forward = normalize(sub(pose.target, pose.position))
  const right = forward ? normalize(cross(forward, pose.up)) : null
  if (!right) return null
  const a = project(pose.target)
  const b = project({ x: pose.target.x + right.x, y: pose.target.y + right.y, z: pose.target.z + right.z })
  if (!a || !b) return null
  const span = Math.hypot(b.x - a.x, b.y - a.y)
  return Number.isFinite(span) && span > 0 ? span : null
}

type FrameListener = (frame: CameraFrame) => void
const frameListeners = new WeakMap<object, Set<FrameListener>>()

export function onCameraFrameOf(canvas: object, listener: FrameListener): () => void {
  const listeners = frameListeners.get(canvas) ?? new Set<FrameListener>()
  frameListeners.set(canvas, listeners)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyCameraFrame(canvas: object, frame: CameraFrame): void {
  for (const listener of frameListeners.get(canvas) ?? []) listener(frame)
}
