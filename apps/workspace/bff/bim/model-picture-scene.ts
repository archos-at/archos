import type { ShapeElement, ShapePart } from './model-shape-wire'

export type Vector = readonly [number, number, number]
export type Box = ShapeElement['box']

export const TONE = { nothing: 0, ground: 1, wall: 2, roof: 3, floor: 4, frame: 5, door: 6, pane: 7, terrain: 8, room: 9 } as const
export type Tone = (typeof TONE)[keyof typeof TONE]

export interface Scene {
  parts: readonly ShapePart[]
  points: readonly Float64Array[]
  tones: readonly Uint8Array[]
  glass: readonly Uint8Array[]
  box: Box
  hasTerrain: boolean
}

const AIR = new Set(['IfcSpace'])
const TERRAIN = new Set(['IfcSite', 'IfcGeographicElement'])
/** A volume one sees through that is no building part: a zoning envelope, a clearance zone. */
const isHelperVolume = ({ ifcType, glass }: ShapeElement): boolean => glass === true && ifcType === 'IfcBuildingElementProxy'
const STEPS = 65_535
const CELLS = 96
const AS_LARGE_AS_A_BUILDING = 0.25

export const sizeOf = (box: Box): Vector => [box[3] - box[0], box[4] - box[1], box[5] - box[2]]
export const middleOf = (box: Box): Vector => [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2]
export const radiusOf = (box: Box): number => Math.max(Math.hypot(...sizeOf(box)) / 2, 0.5)

const spanning = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3]), Math.max(a[4], b[4]), Math.max(a[5], b[5])]
const around = (boxes: readonly Box[]): Box => boxes.reduce(spanning, [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity])

function toneOf({ ifcType, globalId }: ShapeElement, glazed: ReadonlySet<string>): Tone {
  if (AIR.has(ifcType)) return TONE.room
  if (TERRAIN.has(ifcType)) return TONE.terrain
  if (/^IfcRoof/.test(ifcType)) return TONE.roof
  if (/^Ifc(?:Slab|Stair|Ramp|Footing|Covering|Pavement)/.test(ifcType)) return TONE.floor
  if (/^IfcDoor/.test(ifcType)) return TONE.door
  if (/^Ifc(?:Window|Plate)/.test(ifcType)) return globalId !== null && glazed.has(globalId) ? TONE.frame : TONE.pane
  if (/^Ifc(?:Member|Railing|CurtainWall)/.test(ifcType)) return TONE.frame
  return TONE.wall
}

function groupedInPlan(boxes: readonly Box[]): Box[][] {
  const [x0, , z0, x1, , z1] = around(boxes)
  const cell = Math.max(x1 - x0, z1 - z0, 1) / CELLS
  const at = (value: number, from: number) => Math.min(CELLS - 1, Math.max(0, Math.floor((value - from) / cell)))
  const taken = new Uint8Array(CELLS * CELLS)
  for (const box of boxes) {
    for (let z = at(box[2], z0); z <= at(box[5], z0); z += 1) taken.fill(1, z * CELLS + at(box[0], x0), z * CELLS + at(box[3], x0) + 1)
  }
  const group = new Int32Array(CELLS * CELLS).fill(-1)
  let groups = 0
  for (let start = 0; start < taken.length; start += 1) {
    if (!taken[start] || group[start] !== -1) continue
    const open = [start]
    group[start] = groups
    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      const x = next % CELLS
      const z = Math.floor(next / CELLS)
      for (let nz = Math.max(0, z - 1); nz <= Math.min(CELLS - 1, z + 1); nz += 1) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(CELLS - 1, x + 1); nx += 1) {
          const near = nz * CELLS + nx
          if (!taken[near] || group[near] !== -1) continue
          group[near] = groups
          open.push(near)
        }
      }
    }
    groups += 1
  }
  const grouped = Array.from({ length: groups }, (): Box[] => [])
  for (const box of boxes) grouped[group[at(box[2], z0) * CELLS + at(box[0], x0)]!]!.push(box)
  return grouped
}

function gapBetween(a: Box, b: Box): number {
  const x = Math.max(0, a[0] - b[3], b[0] - a[3])
  const z = Math.max(0, a[2] - b[5], b[2] - a[5])
  return Math.hypot(x, z)
}

/** The building and what belongs beside it: a small thing standing apart, or anything far off, would only shrink it to a dot. */
export function withoutStrays(boxes: readonly Box[]): Box[] {
  let kept = [...boxes]
  for (let round = 0; round < 6; round += 1) {
    const groups = groupedInPlan(kept).map((group) => ({ group, box: around(group) }))
    const main = groups.reduce((most, one) => (one.group.length * radiusOf(one.box) > most.group.length * radiusOf(most.box) ? one : most))
    const radius = radiusOf(main.box)
    const near = groups.filter((one) => one === main || (radiusOf(one.box) >= radius * AS_LARGE_AS_A_BUILDING && gapBetween(one.box, main.box) <= radius * 2))
    if (near.length === groups.length) return kept
    kept = near.flatMap((one) => one.group)
  }
  return kept
}

function pointsOf(part: ShapePart): Float64Array {
  const { corners, box } = part
  const [x, y, z] = sizeOf(box)
  const points = new Float64Array(part.vertices * 3)
  for (let from = 0, to = 0; to < points.length; from += 4, to += 3) {
    points[to] = box[0] + (corners[from]! / STEPS) * x
    points[to + 1] = box[1] + (corners[from + 1]! / STEPS) * y
    points[to + 2] = box[2] + (corners[from + 2]! / STEPS) * z
  }
  return points
}

/** What of a model is drawn, and as what: its building, or its rooms where it holds nothing else. Null for a model with neither. */
export function sceneOf(parts: readonly ShapePart[]): Scene | null {
  const elements = parts.flatMap((part) => part.elements)
  const isTerrain = (element: ShapeElement) => TERRAIN.has(element.ifcType)
  const isBuilt = (element: ShapeElement) => !AIR.has(element.ifcType) && !isTerrain(element) && !isHelperVolume(element)
  const subject = [isBuilt, (element: ShapeElement) => !isTerrain(element), () => true].map((wanted) => elements.filter(wanted)).find((found) => found.length > 0)
  if (!subject) return null
  const kept = new Set(withoutStrays(subject.map((element) => element.box)))
  const glazed = new Set(elements.flatMap((element) => (element.glass && element.globalId !== null ? [element.globalId] : [])))
  const shown = (element: ShapeElement) => isTerrain(element) || kept.has(element.box)
  return {
    parts,
    points: parts.map(pointsOf),
    tones: parts.map((part) => Uint8Array.from(part.elements, (element) => (shown(element) ? toneOf(element, glazed) : TONE.nothing))),
    glass: parts.map((part) => Uint8Array.from(part.elements, (element) => (element.glass ? 1 : 0))),
    box: around([...kept]),
    hasTerrain: subject.length < elements.length && elements.some(isTerrain),
  }
}

export function wallAngleOf({ parts, points, tones }: Scene): number {
  const bins = new Float64Array(180)
  parts.forEach(({ corners, lines }, index) => {
    const at = points[index]!
    for (let line = 0; line + 1 < lines.length; line += 2) {
      const a = lines[line]!
      const b = lines[line + 1]!
      const tone = tones[index]![corners[a * 4 + 3]!]!
      if (tone === TONE.nothing || tone === TONE.terrain) continue
      const x = at[b * 3]! - at[a * 3]!
      const y = at[b * 3 + 1]! - at[a * 3 + 1]!
      const z = at[b * 3 + 2]! - at[a * 3 + 2]!
      const length = Math.hypot(x, z)
      if (length < 0.5 || Math.abs(y) > length * 0.02) continue
      const quarter = Math.atan2(z, x) / (Math.PI / 2)
      bins[Math.round((quarter - Math.floor(quarter)) * bins.length) % bins.length]! += length
    }
  })
  return (bins.indexOf(Math.max(...bins)) / bins.length) * (Math.PI / 2)
}
