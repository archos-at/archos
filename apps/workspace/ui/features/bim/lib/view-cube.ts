import type { BimCameraView } from './viewer-camera'
import type { Vec3 } from './viewpoint'
import { type CameraPose, screenAxes } from './camera-frame'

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
