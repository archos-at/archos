import type { BimCameraView } from './viewer-camera'
import type { Vec3 } from './viewpoint'

export interface CameraPose {
  position: Vec3
  target: Vec3
  up: Vec3
}

export type CubeFace = Exclude<BimCameraView, 'iso'> | 'bottom'

interface FaceFrame {
  face: CubeFace
  normal: Vec3
  right: Vec3
  down: Vec3
}

/** Each face as its viewer sees it from outside, in the renderer's Y-up frame: north is -Z, east is +X, and the top reads north up. */
const FACES: readonly FaceFrame[] = [
  { face: 'top', normal: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 }, down: { x: 0, y: 0, z: 1 } },
  { face: 'south', normal: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 }, down: { x: 0, y: -1, z: 0 } },
  { face: 'north', normal: { x: 0, y: 0, z: -1 }, right: { x: -1, y: 0, z: 0 }, down: { x: 0, y: -1, z: 0 } },
  { face: 'east', normal: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: -1 }, down: { x: 0, y: -1, z: 0 } },
  { face: 'west', normal: { x: -1, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, down: { x: 0, y: -1, z: 0 } },
  { face: 'bottom', normal: { x: 0, y: -1, z: 0 }, right: { x: -1, y: 0, z: 0 }, down: { x: 0, y: 0, z: 1 } },
]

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

export interface PlacedFace {
  face: CubeFace
  transform: string
  visible: boolean
}

const fixed = (n: number): string => (Math.abs(n) < 1e-6 ? '0' : String(Number(n.toFixed(4))))

/** The six faces of a cube of edge `size` turned the way the camera sees the model; a face is visible when it faces the viewer. */
export function placeCubeFaces(pose: CameraPose, size: number): PlacedFace[] | null {
  const toScreen = screenAxes(pose)
  if (!toScreen) return null
  const half = size / 2
  return FACES.map(({ face, normal, right, down }) => {
    const a = toScreen(right)
    const b = toScreen(down)
    const n = toScreen(normal)
    const m = [a.x, a.y, a.z, 0, b.x, b.y, b.z, 0, n.x, n.y, n.z, 0, n.x * half, n.y * half, n.z * half, 1]
    return { face, transform: `matrix3d(${m.map(fixed).join(',')})`, visible: n.z > 0.02 }
  })
}

type PoseListener = (pose: CameraPose) => void
const poseListeners = new WeakMap<object, Set<PoseListener>>()

export function onCameraPoseOf(canvas: object, listener: PoseListener): () => void {
  const listeners = poseListeners.get(canvas) ?? new Set<PoseListener>()
  poseListeners.set(canvas, listeners)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyCameraPose(canvas: object, pose: CameraPose): void {
  for (const listener of poseListeners.get(canvas) ?? []) listener(pose)
}
