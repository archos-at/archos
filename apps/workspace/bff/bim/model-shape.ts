import { gunzipSync, gzipSync } from 'node:zlib'
import type { MeshData } from '@ifc-lite/geometry'
import { SHAPE_FORMAT, type ShapeElement, type ShapeHeader, type ShapeStorey } from './model-shape-wire'

const TYPE_TEMPLATE = 2
const NOT_BUILT: ReadonlySet<string> = new Set(['IfcOpeningElement', 'IfcOpeningStandardCase', 'IfcVirtualElement', 'IfcAnnotation', 'IfcGrid', 'IfcSpatialZone'])
const STANDS_ON_A_FLOOR = /^Ifc(?:Space|Wall|Door|Column|Stair)/
const SEEN_THROUGH = 0.9
const STEPS = 65_535
const VERTICES_A_PART = 60_000
const MOST_PARTS = 40
const MOST_VERTICES = VERTICES_A_PART * MOST_PARTS
/** Two faces meeting at less than this angle are one surface, and no line is drawn between them. */
const CREASE = Math.cos((28 * Math.PI) / 180)

export interface ShapedElement {
  globalId: string
  ifcType: string
  name: string | null
  storeyName: string | null
}

type Mesh = Pick<MeshData, 'expressId' | 'positions' | 'normals' | 'indices' | 'color' | 'origin' | 'geometryClass' | 'ifcType'>
type Box = [number, number, number, number, number, number]

interface Piece {
  expressId: number
  glass: boolean
  points: number[]
  triangles: number[]
  edges: number[]
  box: Box
}

const emptyBox = (): Box => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
const grown = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3]), Math.max(a[4], b[4]), Math.max(a[5], b[5])]
const volume = (b: Box): number => (b[3] - b[0] + 0.05) * (b[4] - b[1] + 0.05) * (b[5] - b[2] + 0.05)
const millimetres = (value: number): number => Math.round(value * 1000)

function faceOf(points: readonly number[], a: number, b: number, c: number): [number, number, number] {
  const ux = points[b * 3]! - points[a * 3]!, uy = points[b * 3 + 1]! - points[a * 3 + 1]!, uz = points[b * 3 + 2]! - points[a * 3 + 2]!
  const vx = points[c * 3]! - points[a * 3]!, vy = points[c * 3 + 1]! - points[a * 3 + 1]!, vz = points[c * 3 + 2]! - points[a * 3 + 2]!
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
}

export function pieceOf(mesh: Mesh): Piece | null {
  const [ox, oy, oz] = mesh.origin ?? [0, 0, 0]
  const points: number[] = []
  const normals: number[] = []
  const welded: number[] = []
  const known = new Map<string, number>()
  const box = emptyBox()
  for (let at = 0; at + 2 < mesh.positions.length; at += 3) {
    const x = mesh.positions[at]! + ox, y = mesh.positions[at + 1]! + oy, z = mesh.positions[at + 2]! + oz
    if (!Number.isFinite(x + y + z)) return null
    const key = `${millimetres(x)},${millimetres(y)},${millimetres(z)}`
    let index = known.get(key)
    if (index === undefined) {
      index = points.length / 3
      known.set(key, index)
      points.push(x, y, z)
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.min(box[2], z)
      box[3] = Math.max(box[3], x); box[4] = Math.max(box[4], y); box[5] = Math.max(box[5], z)
    }
    welded.push(index)
    normals.push(mesh.normals[at] ?? 0, mesh.normals[at + 1] ?? 0, mesh.normals[at + 2] ?? 0)
  }
  const triangles: number[] = []
  const sides = new Map<string, { a: number; b: number; faces: Array<[number, number, number]> }>()
  for (let at = 0; at + 2 < mesh.indices.length; at += 3) {
    const corners = [mesh.indices[at]!, mesh.indices[at + 1]!, mesh.indices[at + 2]!] as const
    const a = welded[corners[0]]
    let b = welded[corners[1]]
    let c = welded[corners[2]]
    if (a === undefined || b === undefined || c === undefined || a === b || b === c || a === c) continue
    let face = faceOf(points, a, b, c)
    const length = Math.hypot(...face)
    if (length === 0) continue
    const outward = corners.reduce((sum, corner) => sum + face[0] * normals[corner * 3]! + face[1] * normals[corner * 3 + 1]! + face[2] * normals[corner * 3 + 2]!, 0)
    if (outward < 0) {
      ;[b, c] = [c, b]
      face = [-face[0], -face[1], -face[2]]
    }
    triangles.push(a, b, c)
    const unit: [number, number, number] = [face[0] / length, face[1] / length, face[2] / length]
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
      const key = from < to ? `${from}|${to}` : `${to}|${from}`
      const side = sides.get(key)
      if (side) side.faces.push(unit)
      else sides.set(key, { a: from, b: to, faces: [unit] })
    }
  }
  if (triangles.length === 0) return null
  const edges: number[] = []
  for (const { a, b, faces } of sides.values()) {
    const [first, ...rest] = faces as [[number, number, number], ...Array<[number, number, number]>]
    const flat = rest.length > 0 && rest.every((face) => first[0] * face[0] + first[1] * face[1] + first[2] * face[2] > CREASE)
    if (!flat) edges.push(a, b)
  }
  return { expressId: mesh.expressId, glass: (mesh.color?.[3] ?? 1) < SEEN_THROUGH, points, triangles, edges, box }
}

function quantile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) * share)] as number
}

/** Each storey's floor in the shape's own frame, read from what stands on it: an elevation in the file may count from anywhere. */
function storeysOf(pieces: readonly Piece[], elements: ReadonlyMap<number, ShapedElement>): ShapeStorey[] {
  const standing = new Map<string, number[]>()
  const anything = new Map<string, number[]>()
  for (const { expressId, box } of pieces) {
    const element = elements.get(expressId)
    if (!element?.storeyName) continue
    const into = STANDS_ON_A_FLOOR.test(element.ifcType) ? standing : anything
    const heights = into.get(element.storeyName)
    if (heights) heights.push(box[1])
    else into.set(element.storeyName, [box[1]])
  }
  return [...new Set([...standing.keys(), ...anything.keys()])]
    .map((name) => ({ name, floor: quantile(standing.get(name) ?? (anything.get(name) as number[]), standing.has(name) ? 0.2 : 0.5) }))
    .sort((a, b) => a.floor - b.floor)
}

function groupedInParts(pieces: readonly Piece[]): Piece[][] {
  const parts: Piece[][] = []
  let room = 0
  for (const piece of pieces) {
    const vertices = piece.points.length / 3
    if (parts.length === 0 || vertices > room) {
      parts.push([])
      room = VERTICES_A_PART
    }
    parts.at(-1)?.push(piece)
    room -= vertices
  }
  return parts
}

function written(pieces: readonly Piece[], elements: ReadonlyMap<number, ShapedElement>, whole: Omit<ShapeHeader, 'elements' | 'vertices' | 'indices' | 'edges' | 'box'>): Uint8Array {
  const box = pieces.map((piece) => piece.box).reduce(grown, emptyBox())
  const total = (pick: (piece: Piece) => number[]) => pieces.reduce((sum, piece) => sum + pick(piece).length, 0)
  const vertices = total((piece) => piece.points) / 3
  const corners = new Uint16Array(vertices * 4)
  const indices = new Uint32Array(total((piece) => piece.triangles))
  const edges = new Uint32Array(total((piece) => piece.edges))
  let vertex = 0
  let index = 0
  let edge = 0
  const listed = pieces.map((piece, slot): ShapeElement => {
    for (const corner of piece.triangles) indices[index++] = corner + vertex
    for (const corner of piece.edges) edges[edge++] = corner + vertex
    for (let at = 0; at < piece.points.length; at += 3) {
      for (const axis of [0, 1, 2] as const) {
        const span = box[axis + 3]! - box[axis]!
        corners[vertex * 4 + axis] = span > 0 ? Math.round(((piece.points[at + axis]! - box[axis]!) / span) * STEPS) : 0
      }
      corners[vertex * 4 + 3] = slot
      vertex += 1
    }
    const element = elements.get(piece.expressId)
    return {
      globalId: element?.globalId ?? null,
      ifcType: element?.ifcType ?? 'IfcBuildingElementProxy',
      ...(element?.name && { name: element.name }),
      ...(element?.storeyName && { storey: element.storeyName }),
      ...(piece.glass && { glass: true as const }),
      box: piece.box.map((value) => Math.round(value * 100) / 100) as Box,
    }
  })
  const header: ShapeHeader = { ...whole, box, elements: listed, vertices, indices: indices.length, edges: edges.length }
  const json = Buffer.from(JSON.stringify(header), 'utf8')
  const padded = Buffer.alloc(8 + Math.ceil(json.length / 4) * 4, 0x20)
  padded.writeUInt32LE(SHAPE_FORMAT, 0)
  padded.writeUInt32LE(padded.length - 8, 4)
  json.copy(padded, 8)
  return gzipSync(Buffer.concat([padded, Buffer.from(corners.buffer), Buffer.from(indices.buffer), Buffer.from(edges.buffer)]))
}

export function shapeParts(meshes: Iterable<Mesh>, elements: ReadonlyMap<number, ShapedElement>): Uint8Array[] {
  const pieces: Piece[] = []
  const tooLarge: Piece[] = []
  for (const mesh of meshes) {
    const type = elements.get(mesh.expressId)?.ifcType ?? mesh.ifcType ?? ''
    if ((mesh.geometryClass ?? 0) === TYPE_TEMPLATE || NOT_BUILT.has(type)) continue
    const piece = pieceOf(mesh)
    if (piece) (piece.points.length / 3 <= MOST_VERTICES ? pieces : tooLarge).push(piece)
  }
  if (pieces.length === 0) return []
  const whole = pieces.map((piece) => piece.box).reduce(grown, emptyBox())
  const storeys = storeysOf(pieces, elements)
  const parts = groupedInParts(pieces.sort((a, b) => volume(b.box) - volume(a.box)))
  const drawn = parts.slice(0, MOST_PARTS)
  const leftOut = new Set([...tooLarge, ...parts.slice(MOST_PARTS).flat()].map((piece) => piece.expressId)).size
  return drawn.map((part, index) => written(part, elements, { part: index + 1, parts: drawn.length, leftOut, whole, storeys }))
}

export async function meshesOf(source: Uint8Array): Promise<MeshData[]> {
  const { GeometryProcessor } = await import('@ifc-lite/geometry')
  const processor = new GeometryProcessor()
  await processor.init()
  const meshes: MeshData[] = []
  try {
    for await (const event of processor.processAdaptive(source)) if (event.type === 'batch') meshes.push(...event.meshes)
  } finally {
    processor.dispose()
  }
  return meshes
}

export function bound(parts: readonly Uint8Array[]): Uint8Array {
  const lengths = Buffer.alloc(4 + parts.length * 4)
  lengths.writeUInt32LE(parts.length, 0)
  parts.forEach((part, index) => lengths.writeUInt32LE(part.byteLength, 4 + index * 4))
  return Buffer.concat([lengths, ...parts])
}

export function partOf(file: Uint8Array, number: number): Uint8Array | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const count = view.getUint32(0, true)
  if (number < 1 || number > count) return null
  let from = 4 + count * 4
  for (let index = 0; index < number - 1; index += 1) from += view.getUint32(4 + index * 4, true)
  return file.subarray(from, from + view.getUint32(4 + (number - 1) * 4, true))
}

export function partsOf(file: Uint8Array): Uint8Array[] {
  const count = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(0, true)
  return Array.from({ length: count }, (_, index) => partOf(file, index + 1)!)
}

export const unpacked = (part: Uint8Array): Uint8Array => gunzipSync(part)
