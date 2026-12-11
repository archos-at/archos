import { outdoor, printedArea, stampAgrees } from '@/lib/document-rooms/room-facts'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'

export type Place = readonly [number, number]

const STAMP_OFF = 0.005
const STAMPS_TO_NAME = 3

export function outlineArea(points: readonly Place[]): number {
  let twice = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    twice += points[j][0] * points[i][1] - points[i][0] * points[j][1]
  }
  return Math.abs(twice) / 2
}

export function inside([x, y]: Place, outline: readonly Place[]): boolean {
  let within = false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i]
    const [xj, yj] = outline[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within
  }
  return within
}

export function roomAt(rooms: readonly RoomView[], point: Place): RoomView | null {
  let found: RoomView | null = null
  let smallest = Infinity
  for (const room of rooms) {
    if (room.points.length < 3 || !inside(point, room.points)) continue
    const area = outlineArea(room.points)
    if (area < smallest) {
      smallest = area
      found = room
    }
  }
  return found
}

export function boundsOf(points: readonly Place[]): { x: number; y: number; w: number; h: number } {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

export const withCorner = (points: readonly Place[], index: number, to: Place): [number, number][] =>
  points.map((point, at) => (at === index ? [to[0], to[1]] : [point[0], point[1]]))

/** The area while a corner moves: the measured area scaled by how the outline's own area changed. */
export function areaWhileMoving(room: Pick<RoomView, 'points' | 'measurement'>, points: readonly Place[]): number | null {
  const before = outlineArea(room.points)
  if (!room.measurement || before <= 0) return null
  return (room.measurement.value * outlineArea(points)) / before
}

export interface RoomWords {
  unnamed: (number: number) => string
  use: (use: NonNullable<RoomView['use']>) => string
}

export function roomTitle(room: RoomView, index: number, words: RoomWords): string {
  const { label, name } = room
  if (label && name && name !== label && !name.startsWith(label)) return `${label} ${name}`
  if (name || label) return (name ?? label) as string
  const stamp = room.stamp.filter((line) => line !== room.printedArea)
  if (stamp.length > 0) return stamp.join(' ')
  return room.use ? words.use(room.use) : words.unnamed(index + 1)
}

export interface RoomStamp {
  text: string
  differs: boolean
}

export function stampOf(room: Pick<RoomView, 'printedArea' | 'measurement'>): RoomStamp | null {
  const stamp = printedArea(room)
  if (!stamp || !room.printedArea) return null
  const differs = room.measurement ? !stampAgrees(room.measurement.value, stamp) : false
  return { text: room.printedArea, differs }
}

export interface RoomLine {
  room: RoomView
  page: RoomPageView
  index: number
  outdoor: boolean
  area: number | null
}

export interface RoomsTally {
  lines: RoomLine[]
  sum: number
  outdoorSum: number
  withoutArea: number
}

export function roomsTally(pages: readonly RoomPageView[]): RoomsTally {
  const lines = pages
    .filter((page) => page.state === 'read')
    .flatMap((page) =>
      page.rooms.map((room, index) => ({
        room,
        page,
        index,
        outdoor: outdoor(room),
        area: page.stale ? null : (room.measurement?.value ?? null),
      }))
    )
  const total = (picked: RoomLine[]) => picked.reduce((sum, line) => sum + (line.area ?? 0), 0)
  return {
    lines,
    sum: total(lines.filter((line) => !line.outdoor)),
    outdoorSum: total(lines.filter((line) => line.outdoor)),
    withoutArea: lines.filter((line) => line.area === null).length,
  }
}

export type ScaleDoubt =
  | { kind: 'sure' }
  | { kind: 'none' }
  | { kind: 'stamps'; printed: number; ratio: number }
  | { kind: 'unchecked'; printed: number }

interface StampEvidence {
  printed: number
  stamp: number
  measured: number
  perimeter: number | null
  implied: number
}

function evidenceOf(room: RoomView): StampEvidence | null {
  const measurement = room.measurement
  const stamp = printedArea(room)
  const printed = measurement?.scaleRatio ?? null
  if (!measurement || !stamp || !printed || measurement.value <= 0 || stamp.value <= 0) return null
  return {
    printed,
    stamp: stamp.value,
    measured: measurement.value,
    perimeter: measurement.perimeter ?? null,
    implied: printed * Math.sqrt(stamp.value / measurement.value),
  }
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Whether the stamps' misfit grows with the area (a scale error) rather than with the perimeter (an outline error). */
function followsArea(evidence: readonly StampEvidence[]): boolean {
  const withPerimeter = evidence.filter((item): item is StampEvidence & { perimeter: number } => item.perimeter !== null)
  if (withPerimeter.length < STAMPS_TO_NAME) {
    const middle = median(evidence.map((item) => item.implied))
    return evidence.every((item) => Math.abs(item.implied / middle - 1) <= STAMP_OFF)
  }
  const sum = (pick: (item: (typeof withPerimeter)[number]) => number) => withPerimeter.reduce((total, item) => total + pick(item), 0)
  const squared = sum((item) => item.stamp * item.measured) / sum((item) => item.measured ** 2)
  const perMetre = sum((item) => (item.stamp - item.measured) * item.perimeter) / sum((item) => item.perimeter ** 2)
  const byArea = sum((item) => (item.stamp - squared * item.measured) ** 2)
  const byPerimeter = sum((item) => (item.stamp - item.measured - perMetre * item.perimeter) ** 2)
  return byArea < byPerimeter
}

/** Whether the scale of a page's areas is in doubt, and what the room stamps say about it. */
export function scaleDoubt(rooms: readonly RoomView[]): ScaleDoubt {
  const states = rooms.flatMap((room) => {
    const state = room.measurement?.scaleState ?? room.noNumber?.scaleState
    return state ? [state] : []
  })
  if (states.includes('verified')) return { kind: 'sure' }
  if (!states.includes('estimated')) return states.length > 0 ? { kind: 'none' } : { kind: 'sure' }
  const evidence = rooms.flatMap((room) => {
    const found = evidenceOf(room)
    return found ? [found] : []
  })
  const ratios = rooms.flatMap((room) => (room.measurement?.scaleRatio ? [room.measurement.scaleRatio] : []))
  if (ratios.length === 0) return { kind: 'none' }
  const printed = median(ratios)
  const off = evidence.filter((item) => Math.abs(item.implied / item.printed - 1) > STAMP_OFF)
  if (off.length >= STAMPS_TO_NAME && followsArea(off)) return { kind: 'stamps', printed, ratio: median(off.map((item) => item.implied)) }
  const holding = evidence.length - off.length
  return holding > 0 && holding >= off.length ? { kind: 'sure' } : { kind: 'unchecked', printed }
}

export const inDoubt = (doubt: ScaleDoubt): boolean => doubt.kind !== 'sure'
