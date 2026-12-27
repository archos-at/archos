import { middleOf, radiusOf, TONE, type Box, type Scene, type Vector } from './model-picture-scene'

const LENS = (18 * Math.PI) / 180
const LOOKING_DOWN = (24 * Math.PI) / 180
const FILLED = 0.9

/** What each pixel sees first: `near` is one over its distance (0 for nothing), `face` the packed tone and normal of the surface there. */
export interface Surface {
  width: number
  height: number
  near: Float32Array
  face: Uint32Array
}

export const surfaceOf = (width: number, height: number): Surface => ({ width, height, near: new Float32Array(width * height), face: new Uint32Array(width * height) })

/** Whether a pane is what this pixel sees first; one flush with the surface behind it counts, or the two would show in stripes. */
export const isPaned = (glass: Surface, solid: Surface, pixel: number): boolean => glass.near[pixel]! > 0 && glass.near[pixel]! >= solid.near[pixel]! * 0.9999

export const faceOf = (tone: number, x: number, y: number, z: number): number =>
  ((tone << 24) | ((Math.round(x * 127) + 128) << 16) | ((Math.round(y * 127) + 128) << 8) | (Math.round(z * 127) + 128)) >>> 0
export const toneIn = (face: number): number => face >>> 24
export const normalIn = (face: number): Vector => [(((face >>> 16) & 255) - 128) / 127, (((face >>> 8) & 255) - 128) / 127, ((face & 255) - 128) / 127]

export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const crossed = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a: Vector): Vector => {
  const length = Math.hypot(...a) || 1
  return [a[0] / length, a[1] / length, a[2] / length]
}

/** Where a point of the scene lands: its pixel, and `near` as a surface holds it, which is 0 for a point no closer than `CLOSEST`. */
export type Project = (x: number, y: number, z: number, into: Float64Array, at: number) => void

const CLOSEST = 0.05

export interface Camera {
  width: number
  height: number
  eye: Vector
  right: Vector
  up: Vector
  forward: Vector
  focal: number
  centreX: number
  centreY: number
}

export function cameraOn(box: Box, azimuth: number, width: number, height: number): Camera {
  const flat = Math.cos(LOOKING_DOWN)
  const back: Vector = [Math.cos(azimuth) * flat, Math.sin(LOOKING_DOWN), Math.sin(azimuth) * flat]
  const forward: Vector = [-back[0], -back[1], -back[2]]
  const right = unit(crossed(forward, [0, 1, 0]))
  const up = crossed(right, forward)
  const centre = middleOf(box)
  const distance = radiusOf(box) / Math.sin(LENS / 2)
  const eye: Vector = [centre[0] + back[0] * distance, centre[1] + back[1] * distance, centre[2] + back[2] * distance]
  let left = Infinity, rightmost = -Infinity, bottom = Infinity, top = -Infinity
  for (let corner = 0; corner < 8; corner += 1) {
    const seen: Vector = [box[corner & 1 ? 3 : 0] - eye[0], box[corner & 2 ? 4 : 1] - eye[1], box[corner & 4 ? 5 : 2] - eye[2]]
    const x = dot(seen, right) / dot(seen, forward)
    const y = dot(seen, up) / dot(seen, forward)
    left = Math.min(left, x)
    rightmost = Math.max(rightmost, x)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  const focal = FILLED * Math.min(width / (rightmost - left), height / (top - bottom))
  return { width, height, eye, right, up, forward, focal, centreX: width / 2 - ((left + rightmost) / 2) * focal, centreY: height / 2 + ((top + bottom) / 2) * focal }
}

export const seenBy = ({ eye, right, up, forward, focal, centreX, centreY }: Camera): Project => (px, py, pz, into, at) => {
  const x = px - eye[0], y = py - eye[1], z = pz - eye[2]
  const deep = x * forward[0] + y * forward[1] + z * forward[2]
  const near = deep >= CLOSEST ? 1 / deep : 0
  into[at] = centreX + (x * right[0] + y * right[1] + z * right[2]) * near * focal
  into[at + 1] = centreY - (x * up[0] + y * up[1] + z * up[2]) * near * focal
  into[at + 2] = near
}

export const sightThrough = ({ right, up, forward, focal, centreX, centreY }: Camera, x: number, y: number): Vector => {
  const u = (x + 0.5 - centreX) / focal
  const v = (centreY - y - 0.5) / focal
  return [forward[0] + right[0] * u + up[0] * v, forward[1] + right[1] * u + up[1] * v, forward[2] + right[2] * u + up[2] * v]
}

function fill(surface: Surface, seen: Float64Array, a: number, b: number, c: number, face: number): void {
  const an = seen[a + 2]!, bn = seen[b + 2]!, cn = seen[c + 2]!
  if (an <= 0 || bn <= 0 || cn <= 0) return
  const ax = seen[a]!, ay = seen[a + 1]!
  const abx = seen[b]! - ax, aby = seen[b + 1]! - ay
  const acx = seen[c]! - ax, acy = seen[c + 1]! - ay
  const area = abx * acy - aby * acx
  if (area === 0) return
  const { width, height, near, face: faces } = surface
  const fromX = Math.max(0, Math.ceil(ax + Math.min(0, abx, acx) - 0.5))
  const toX = Math.min(width - 1, Math.floor(ax + Math.max(0, abx, acx) - 0.5))
  const fromY = Math.max(0, Math.ceil(ay + Math.min(0, aby, acy) - 0.5))
  const toY = Math.min(height - 1, Math.floor(ay + Math.max(0, aby, acy) - 0.5))
  const stepB = acy / area
  const stepC = -aby / area
  const nearB = bn - an
  const nearC = cn - an
  const dx = fromX + 0.5 - ax
  for (let y = fromY; y <= toY; y += 1) {
    const dy = y + 0.5 - ay
    let shareB = (dx * acy - dy * acx) / area
    let shareC = (dy * abx - dx * aby) / area
    for (let pixel = y * width + fromX; pixel <= y * width + toX; pixel += 1) {
      if (shareB >= -1e-9 && shareC >= -1e-9 && shareB + shareC <= 1.000000001) {
        const here = an + shareB * nearB + shareC * nearC
        if (here > near[pixel]!) {
          near[pixel] = here
          faces[pixel] = face
        }
      }
      shareB += stepB
      shareC += stepC
    }
  }
}

function fillCut(surface: Surface, corners: readonly Vector[], { eye, forward }: Camera, project: Project, face: number): void {
  const depths = corners.map((corner) => dot([corner[0] - eye[0], corner[1] - eye[1], corner[2] - eye[2]], forward) - CLOSEST * 2)
  const seen = new Float64Array(12)
  let count = 0
  const keep = (point: Vector) => {
    project(point[0], point[1], point[2], seen, count * 3)
    count += 1
  }
  corners.forEach((from, index) => {
    const next = (index + 1) % 3
    const to = corners[next]!
    const here = depths[index]!
    const there = depths[next]!
    if (here > 0) keep(from)
    if (here > 0 === there > 0) return
    const share = here / (here - there)
    keep([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share])
  })
  if (count >= 3) fill(surface, seen, 0, 3, 6, face)
  if (count === 4) fill(surface, seen, 0, 6, 9, face)
}

export function drawInto(solid: Surface, glass: Surface | null, scene: Scene, project: Project, from: Camera | { terrain: false }, parts = scene.parts.length): void {
  for (let index = 0; index < parts; index += 1) {
    const { triangles, corners } = scene.parts[index]!
    const points = scene.points[index]!
    const seen = new Float64Array(points.length)
    for (let at = 0; at < points.length; at += 3) project(points[at]!, points[at + 1]!, points[at + 2]!, seen, at)
    const camera = 'eye' in from ? from : null
    for (let at = 0; at + 2 < triangles.length; at += 3) {
      const slot = corners[triangles[at]! * 4 + 3]!
      const tone = scene.tones[index]![slot]!
      if (tone === TONE.nothing || (camera === null && tone === TONE.terrain)) continue
      const into = scene.glass[index]![slot] ? glass : solid
      if (!into) continue
      const a = triangles[at]! * 3, b = triangles[at + 1]! * 3, c = triangles[at + 2]! * 3
      if (camera === null) {
        fill(into, seen, a, b, c, 0)
        continue
      }
      const ax = points[a]!, ay = points[a + 1]!, az = points[a + 2]!
      const ux = points[b]! - ax, uy = points[b + 1]! - ay, uz = points[b + 2]! - az
      const vx = points[c]! - ax, vy = points[c + 1]! - ay, vz = points[c + 2]! - az
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (length === 0) continue
      const { eye } = camera
      const towards = (eye[0] - ax) * nx + (eye[1] - ay) * ny + (eye[2] - az) * nz < 0 ? -length : length
      const face = faceOf(tone, nx / towards, ny / towards, nz / towards)
      if (seen[a + 2]! > 0 && seen[b + 2]! > 0 && seen[c + 2]! > 0) fill(into, seen, a, b, c, face)
      else fillCut(into, [a, b, c].map((from): Vector => [points[from]!, points[from + 1]!, points[from + 2]!]), camera, project, face)
    }
  }
}
