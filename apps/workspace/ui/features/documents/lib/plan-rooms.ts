import { countedArea, outdoor, printedArea, stampAgrees } from '@/lib/document-rooms/room-facts'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import { boundsOf, inside, polygonArea } from './sheet-pointing'

export type Place = readonly [number, number]

const STAMP_OFF = 0.005
const STAMPS_TO_NAME = 3

export function roomAt(rooms: readonly RoomView[], point: Place): RoomView | null {
  let found: RoomView | null = null
  let smallest = Infinity
  for (const room of rooms) {
    if (room.points.length < 3 || !inside(point, room.points)) continue
    const area = polygonArea(room.points)
    if (area < smallest) {
      smallest = area
      found = room
    }
  }
  return found
}

export function roomBox({ points, labelAt }: Pick<RoomView, 'points' | 'labelAt'>): { x: number; y: number; w: number; h: number } {
  if (points.length < 3) return { x: labelAt[0], y: labelAt[1], w: 0, h: 0 }
  const [x, y, w, h] = boundsOf(points)
  return { x, y, w, h }
}

export const withCorner = (points: readonly Place[], index: number, to: Place): [number, number][] =>
  points.map((point, at) => (at === index ? [to[0], to[1]] : [point[0], point[1]]))

/** The area while a corner moves: the measured area scaled by how the outline's own area changed. */
export function areaWhileMoving(room: Pick<RoomView, 'points' | 'measurement'>, points: readonly Place[]): number | null {
  const before = polygonArea(room.points)
  if (!room.measurement || before <= 0) return null
  return (room.measurement.value * polygonArea(points)) / before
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

export function roomLines(pages: readonly RoomPageView[]): RoomLine[] {
  return pages
    .filter((page) => page.state === 'read')
    .flatMap((page) =>
      page.rooms.map((room, index) => ({
        room,
        page,
        index,
        outdoor: outdoor(room),
        area: countedArea(room, page),
      }))
    )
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

const scaleOf = (room: RoomView) => room.measurement?.scaleState ?? room.noNumber?.scaleState ?? null

/** Whether the scale of a page's areas is in doubt, and what the room stamps say about it. */
export function scaleDoubt(rooms: readonly RoomView[]): ScaleDoubt {
  const estimated = rooms.filter((room) => scaleOf(room) === 'estimated')
  if (estimated.length === 0) {
    const states = rooms.map(scaleOf)
    return states.some((state) => state !== null) && !states.includes('verified') ? { kind: 'none' } : { kind: 'sure' }
  }
  const evidence = estimated.flatMap((room) => {
    const found = evidenceOf(room)
    return found ? [found] : []
  })
  const ratios = estimated.flatMap((room) => (room.measurement?.scaleRatio ? [room.measurement.scaleRatio] : []))
  if (ratios.length === 0) return { kind: 'none' }
  const printed = median(ratios)
  const off = evidence.filter((item) => Math.abs(item.implied / item.printed - 1) > STAMP_OFF)
  if (off.length >= STAMPS_TO_NAME && followsArea(off)) return { kind: 'stamps', printed, ratio: median(off.map((item) => item.implied)) }
  const holding = evidence.length - off.length
  return holding > 0 && holding >= off.length ? { kind: 'sure' } : { kind: 'unchecked', printed }
}

export const inDoubt = (doubt: ScaleDoubt): boolean => doubt.kind !== 'sure'

export const areaInDoubt = (room: RoomView, doubt: ScaleDoubt): boolean => inDoubt(doubt) && scaleOf(room) !== 'verified'

export function explainedByScale(room: RoomView, doubt: ScaleDoubt): boolean {
  const measurement = room.measurement
  const stamp = printedArea(room)
  if (doubt.kind !== 'stamps' || measurement?.scaleState !== 'estimated' || !measurement.scaleRatio || !stamp) return false
  return stampAgrees(measurement.value * (doubt.ratio / measurement.scaleRatio) ** 2, stamp)
}
