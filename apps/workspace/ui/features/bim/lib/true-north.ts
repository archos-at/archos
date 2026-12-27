import type { Vec3 } from './viewpoint'

const HEAD_BYTES = 4 * 1024 * 1024
const CONTEXT = /IFCGEOMETRICREPRESENTATIONCONTEXT\s*\(([^;]*)\)\s*;/gi
const DIRECTION = /(#\d+)\s*=\s*IFCDIRECTION\s*\(\s*\(([^)]*)\)/gi

export interface TrueNorth {
  eastward: number
  northward: number
}

/** The model context's TrueNorth, read from the head of a STEP file where contexts sit; null when it names none. */
export function trueNorthOf(bytes: Uint8Array): TrueNorth | null {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, HEAD_BYTES))
  for (const match of text.matchAll(CONTEXT)) {
    const ref = /,\s*(#\d+)\s*$/.exec(match[1] ?? '')?.[1]
    if (!ref) continue
    const direction = [...text.matchAll(DIRECTION)].find((candidate) => candidate[1] === ref)
    const [x, y] = (direction?.[2] ?? '').split(',').map((ratio) => Number.parseFloat(ratio))
    const length = Math.hypot(x ?? NaN, y ?? NaN)
    if (Number.isFinite(length) && length > 1e-9) return { eastward: x! / length, northward: y! / length }
  }
  return null
}

/** True north in the viewer's Y-up render frame, where project north is -Z; project north when the file names none. */
export function northInRenderFrame(north: TrueNorth | null): Vec3 {
  const { eastward, northward } = north ?? { eastward: 0, northward: 1 }
  return { x: eastward, y: 0, z: -northward }
}

/** Degrees clockwise from screen up that a north arrow points, from north in CSS screen axes; null when north points at the viewer. */
export function arrowDegrees(screen: Vec3): number | null {
  if (Math.hypot(screen.x, screen.y) < 0.2) return null
  return (Math.atan2(screen.x, -screen.y) * 180) / Math.PI
}
