import type { DetectedRoom, TapeRooms } from '@/lib/drawing-tape/wire'
import { formatRounded, formatTolerance, type ReadingNumbers } from './tape-format'

export interface RoomsTotal {
  reading: ReadingNumbers | null
  measured: number
  unmeasured: number
  notRooms: number
  estimated: boolean
}

export const NOT_A_ROOM_BELOW = 0.5
export const SEVERAL_FROM = 0.5

export const isRoom = (room: DetectedRoom): boolean => !room.reading || room.reading.room >= NOT_A_ROOM_BELOW
export const maybeSeveral = (room: DetectedRoom): boolean => (room.reading?.several ?? 0) >= SEVERAL_FROM

export const roomName = (
  room: DetectedRoom,
  index: number,
  unnamed: (number: number) => string,
  used?: (use: NonNullable<DetectedRoom['reading']>['use'], number: number) => string,
): string => {
  if (room.name) return room.name
  if (room.stamp.length > 0) return room.stamp.join(' ')
  if (room.use && used) return used(room.use, index + 1)
  return room.reading && used && isRoom(room) ? used(room.reading.use, index + 1) : unnamed(index + 1)
}

export function roomsTotal(found: TapeRooms): RoomsTotal {
  const rooms = found.rooms.filter(isRoom)
  const measured = rooms.flatMap((room) => (room.measurement ? [room.measurement] : []))
  const sum = (pick: (reading: (typeof measured)[number]) => number) => measured.reduce((total, reading) => total + pick(reading), 0)
  return {
    reading: measured.length > 0 ? { value: sum((r) => r.value), low: sum((r) => r.low), high: sum((r) => r.high), unit: 'm2' } : null,
    measured: measured.length,
    unmeasured: rooms.length - measured.length,
    notRooms: found.rooms.length - rooms.length,
    estimated: measured.some((reading) => reading.provenance === 'vector_estimated'),
  }
}

export const readingText = (reading: ReadingNumbers, locale: string, withTolerance: (value: string, tolerance: string) => string) =>
  withTolerance(formatRounded(reading, locale), formatTolerance(reading, locale))

export interface RoomsCsvCopy {
  head: { room: string; use: string; area: string; low: string; high: string; basis: string; printed: string; agrees: string }
  yes: string
  no: string
  measuredConfirmed: string
  measuredEstimated: string
  notMeasured: string
}

const quoted = (value: string): string => (/[",\r\n;]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)
const textCell = (value: string): string => quoted(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value)
const metres = (value: number): string => value.toFixed(3)

function basisOf(room: DetectedRoom, copy: RoomsCsvCopy): string {
  if (!room.measurement) return copy.notMeasured
  return room.measurement.provenance === 'vector_verified' ? copy.measuredConfirmed : copy.measuredEstimated
}

function agreesOf(room: DetectedRoom, copy: RoomsCsvCopy): string {
  const agrees = room.measurement?.printedCheck?.agrees
  return agrees === true ? copy.yes : agrees === false ? copy.no : ''
}

export function roomsCsv(found: TapeRooms, names: readonly string[], copy: RoomsCsvCopy, uses: readonly string[] = []): string {
  const { head } = copy
  const rows = found.rooms.map((room, index) => [
    textCell(names[index] ?? ''),
    textCell(uses[index] ?? ''),
    room.measurement ? metres(room.measurement.value) : '',
    room.measurement ? metres(room.measurement.low) : '',
    room.measurement ? metres(room.measurement.high) : '',
    textCell(basisOf(room, copy)),
    textCell(room.printedArea ?? ''),
    textCell(agreesOf(room, copy)),
  ])
  const heads = [head.room, head.use, head.area, head.low, head.high, head.basis, head.printed, head.agrees].map(textCell)
  return `\uFEFF${[heads, ...rows].map((line) => line.join(',')).join('\r\n')}\r\n`
}

export function downloadText(text: string, fileName: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export const roomCentreY = (room: DetectedRoom): number => {
  const ys = room.points.map(([, y]) => y)
  return (Math.min(...ys) + Math.max(...ys)) / 2
}
