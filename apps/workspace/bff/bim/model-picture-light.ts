import { middleOf, radiusOf, TONE, type Scene, type Tone, type Vector } from './model-picture-scene'
import { crossed, dot, drawInto, isPaned, normalIn, seenBy, sightThrough, surfaceOf, toneIn, unit, type Camera, type Surface } from './model-picture-raster'

const SHADOW_SIDE = 1536
const ROTATIONS = 4
const PROBES = 6

const PAINT: Record<Tone, Vector> = {
  [TONE.nothing]: [0, 0, 0],
  [TONE.ground]: [0, 0, 0],
  [TONE.wall]: [250, 249, 246],
  [TONE.roof]: [216, 212, 205],
  [TONE.floor]: [230, 227, 221],
  [TONE.frame]: [196, 192, 185],
  [TONE.door]: [170, 163, 153],
  [TONE.pane]: [118, 128, 135],
  [TONE.terrain]: [222, 219, 212],
  [TONE.room]: [226, 230, 233],
}
const GLASS: Vector = [104, 118, 128]
const GLASS_COVERS = 0.62
const INK: Vector = [38, 36, 34]
const OUTLINE = 0.85
const STEP = 0.62
const CREASE = 0.4
const JOINT = 0.28

function sunlightOn(scene: Scene, seen: Surface, camera: Camera, sun: Vector): Float32Array {
  const right = unit(crossed([0, 1, 0], sun))
  const up = crossed(sun, right)
  const centre = middleOf(scene.box)
  const radius = radiusOf(scene.box) * 1.1
  const scale = SHADOW_SIDE / (radius * 2)
  const along = (x: number, y: number, z: number, axis: Vector) => (x - centre[0]) * axis[0] + (y - centre[1]) * axis[1] + (z - centre[2]) * axis[2]
  const lit = surfaceOf(SHADOW_SIDE, SHADOW_SIDE)
  drawInto(lit, null, scene, (x, y, z, into, at) => {
    into[at] = SHADOW_SIDE / 2 + along(x, y, z, right) * scale
    into[at + 1] = SHADOW_SIDE / 2 + along(x, y, z, up) * scale
    into[at + 2] = along(x, y, z, sun) + radius * 8
  }, { terrain: false })
  const lift = 2.2 / scale
  const light = new Float32Array(seen.near.length)
  for (let pixel = 0; pixel < light.length; pixel += 1) {
    const near = seen.near[pixel]!
    if (near === 0) continue
    const normal = normalIn(seen.face[pixel]!)
    if (dot(normal, sun) <= 0) continue
    const sight = sightThrough(camera, pixel % seen.width, Math.floor(pixel / seen.width))
    const x = camera.eye[0] + sight[0] / near + normal[0] * lift
    const y = camera.eye[1] + sight[1] / near + normal[1] * lift
    const z = camera.eye[2] + sight[2] / near + normal[2] * lift
    const column = Math.floor(SHADOW_SIDE / 2 + along(x, y, z, right) * scale)
    const row = Math.floor(SHADOW_SIDE / 2 + along(x, y, z, up) * scale)
    const height = along(x, y, z, sun) + radius * 8 + lift
    let reached = 0
    for (let dy = -2; dy <= 2; dy += 2) {
      for (let dx = -2; dx <= 2; dx += 2) {
        const outside = column + dx < 0 || row + dy < 0 || column + dx >= SHADOW_SIDE || row + dy >= SHADOW_SIDE
        if (outside || lit.near[(row + dy) * SHADOW_SIDE + column + dx]! <= height) reached += 1
      }
    }
    light[pixel] = reached / 9
  }
  return light
}

const PROBE_DIRECTIONS = Float64Array.from({ length: ROTATIONS * ROTATIONS * PROBES * 3 }, (_, at) => {
  const probe = Math.floor(at / 3)
  const count = ROTATIONS * ROTATIONS * PROBES
  const height = 1 - (probe + 0.5) / count
  const flat = Math.sqrt(1 - height * height)
  const turn = probe * 2.399963
  const reach = 0.15 + 0.85 * ((probe * 0.618034) % 1) ** 2
  return ([Math.cos(turn) * flat, height, Math.sin(turn) * flat] as const)[(at % 3) as 0 | 1 | 2] * reach
})

function opennessOf(scene: Scene, seen: Surface, camera: Camera): Float32Array {
  const { width, height, near, face } = seen
  const reach = Math.min(Math.max(radiusOf(scene.box) * 0.09, 0.25), 2.5)
  const project = seenBy(camera)
  const at = new Float64Array(3)
  const raw = new Float32Array(near.length).fill(1)
  for (let y = 0, pixel = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, pixel += 1) {
      if (near[pixel] === 0) continue
      const normal = normalIn(face[pixel]!)
      const side = unit(crossed(Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], normal))
      const other = crossed(normal, side)
      const sight = sightThrough(camera, x, y)
      const px = camera.eye[0] + sight[0] / near[pixel]! + normal[0] * reach * 0.03
      const py = camera.eye[1] + sight[1] / near[pixel]! + normal[1] * reach * 0.03
      const pz = camera.eye[2] + sight[2] / near[pixel]! + normal[2] * reach * 0.03
      const turn = (y % ROTATIONS) * ROTATIONS + (x % ROTATIONS)
      let closed = 0
      for (let probe = 0; probe < PROBES; probe += 1) {
        const from = (probe * ROTATIONS * ROTATIONS + turn) * 3
        const u = PROBE_DIRECTIONS[from]! * reach, n = PROBE_DIRECTIONS[from + 1]! * reach, v = PROBE_DIRECTIONS[from + 2]! * reach
        project(px + side[0] * u + normal[0] * n + other[0] * v, py + side[1] * u + normal[1] * n + other[1] * v, pz + side[2] * u + normal[2] * n + other[2] * v, at, 0)
        const column = Math.floor(at[0]!)
        const row = Math.floor(at[1]!)
        if (column < 0 || row < 0 || column >= width || row >= height) continue
        const there = near[row * width + column]!
        if (there <= at[2]!) continue
        const gap = 1 / at[2]! - 1 / there
        if (gap > reach * 0.02) closed += gap < reach * 2 ? 1 : (reach * 2) / gap
      }
      raw[pixel] = 1 - closed / PROBES
    }
  }
  return averagedOverOneFace(raw, seen)
}

/** Each run of pixels probes in other directions; their mean over one face is what a single pixel could not afford to ask. */
function averagedOverOneFace(raw: Float32Array, { width, height, near, face }: Surface): Float32Array {
  const even = new Float32Array(raw.length)
  for (let y = 0, pixel = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, pixel += 1) {
      if (near[pixel] === 0) continue
      let sum = 0
      let count = 0
      for (let row = Math.max(0, y - 2); row < Math.min(height, y + ROTATIONS - 2); row += 1) {
        for (let column = Math.max(0, x - 2); column < Math.min(width, x + ROTATIONS - 2); column += 1) {
          const other = row * width + column
          if (face[other] !== face[pixel]) continue
          sum += raw[other]!
          count += 1
        }
      }
      even[pixel] = sum / count
    }
  }
  return even
}

function frontOf(solid: Surface, glass: Surface): Surface {
  const front: Surface = { ...solid, near: solid.near.slice(), face: solid.face.slice() }
  for (let pixel = 0; pixel < front.near.length; pixel += 1) {
    if (!isPaned(glass, solid, pixel)) continue
    front.near[pixel] = glass.near[pixel]!
    front.face[pixel] = glass.face[pixel]!
  }
  return front
}

function inkOf({ width, height, near, face }: Surface, camera: Camera): Float32Array {
  const ink = new Float32Array(near.length)
  const between = (pixel: number, x: number, y: number, dx: 0 | 1, dy: 0 | 1): number => {
    const other = pixel + dx + dy * width
    const here = toneIn(face[pixel]!)
    const there = toneIn(face[other]!)
    if (here <= TONE.ground || there <= TONE.ground) return here <= TONE.ground && there <= TONE.ground ? 0 : OUTLINE
    if (face[pixel] === face[other] && Math.abs(near[pixel]! / near[other]! - 1) < 1e-6) return 0
    const a = normalIn(face[pixel]!)
    const b = normalIn(face[other]!)
    const from = sightThrough(camera, x, y)
    const to = sightThrough(camera, x + dx, y + dy)
    const step: Vector = [to[0] / near[other]! - from[0] / near[pixel]!, to[1] / near[other]! - from[1] / near[pixel]!, to[2] / near[other]! - from[2] / near[pixel]!]
    const pixelWide = 1 / (near[pixel]! * camera.focal)
    const offA = Math.abs(dot(step, a))
    const offB = Math.abs(dot(step, b))
    if (Math.min(offA, offB) > Math.max(0.12, pixelWide * 2.5)) return STEP
    if (dot(a, b) < 0.86) return CREASE
    return Math.max(offA, offB) > Math.max(0.03, pixelWide * 1.5) ? JOINT : 0
  }
  for (let y = 0; y + 1 < height; y += 1) {
    for (let x = 0; x + 1 < width; x += 1) {
      const pixel = y * width + x
      const across = between(pixel, x, y, 1, 0)
      const down = between(pixel, x, y, 0, 1)
      if (across > 0) ink[pixel + 1] = Math.max(ink[pixel + 1]!, across)
      if (down > 0) ink[pixel + width] = Math.max(ink[pixel + width]!, down)
      ink[pixel] = Math.max(ink[pixel]!, across, down)
    }
  }
  return ink
}

/** Terrain can run on for kilometres; past the building's surroundings it fades out instead of being cut by the picture's edge. */
function terrainShows(scene: Scene, camera: Camera, near: number, x: number, y: number): number {
  const sight = sightThrough(camera, x, y)
  const px = camera.eye[0] + sight[0] / near
  const pz = camera.eye[2] + sight[2] / near
  const { box } = scene
  const away = Math.hypot(Math.max(0, box[0] - px, px - box[3]), Math.max(0, box[2] - pz, pz - box[5]))
  const share = Math.min(1, away / (radiusOf(box) * 0.45))
  return 1 - share * share * (3 - 2 * share)
}

function fadesBeforeEdge(x: number, y: number, width: number, height: number): number {
  const share = Math.min(1, Math.min(x, y, width - 1 - x, height - 1 - y) / (height * 0.12))
  return share * share * (3 - 2 * share)
}

export function lit(scene: Scene, solid: Surface, glass: Surface, camera: Camera, sun: Vector): Uint8ClampedArray {
  const { width, height } = solid
  const light = sunlightOn(scene, solid, camera, sun)
  const open = opennessOf(scene, solid, camera)
  const front = frontOf(solid, glass)
  const ink = inkOf(front, camera)
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, pixel = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, pixel += 1) {
      const tone = toneIn(solid.face[pixel]!) as Tone
      const paint = PAINT[tone]
      let shade = 0
      let alpha = 0
      if (tone === TONE.ground) {
        alpha = Math.min(0.62, (1 - light[pixel]!) * 0.2 + (1 - open[pixel]!) * 0.42) * fadesBeforeEdge(x, y, width, height)
      } else if (tone !== TONE.nothing) {
        const normal = normalIn(solid.face[pixel]!)
        const sky = 0.58 + 0.04 * (1 + normal[1])
        shade = Math.min(1, sky * (0.35 + 0.65 * open[pixel]!) + 0.46 * Math.max(0, dot(normal, sun)) * light[pixel]!)
        alpha = tone === TONE.terrain ? terrainShows(scene, camera, solid.near[pixel]!, x, y) * fadesBeforeEdge(x, y, width, height) : 1
      }
      const paned = isPaned(glass, solid, pixel)
      const mirrored = paned ? 0.82 + 0.3 * Math.max(0, normalIn(glass.face[pixel]!)[1]) + 0.12 * Math.max(0, dot(normalIn(glass.face[pixel]!), sun)) : 0
      const covers = paned ? GLASS_COVERS : 0
      const drawnOver = covers + alpha * (1 - covers)
      const line = ink[pixel]! * (toneIn(front.face[pixel]!) === TONE.terrain ? alpha : 1)
      const whole = line + drawnOver * (1 - line)
      if (whole <= 0) continue
      for (const channel of [0, 1, 2] as const) {
        const behind = paint[channel] * shade * alpha * (1 - covers) + GLASS[channel] * mirrored * covers
        rgba[pixel * 4 + channel] = (INK[channel] * line + behind * (1 - line)) / whole
      }
      rgba[pixel * 4 + 3] = whole * 255
    }
  }
  return rgba
}
