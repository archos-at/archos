import type { DetectedRoom, TapeRooms } from '@/lib/drawing-tape/wire'
import { formatRounded, formatTolerance, type ReadingNumbers } from './tape-format'

export interface RoomsTotal {
  reading: ReadingNumbers | null
  measured: number
  unmeasured: number
  estimated: boolean
}

export const roomName = (room: DetectedRoom, index: number, unnamed: (number: number) => string): string =>
  room.stamp.length > 0 ? room.stamp.join(' ') : unnamed(index + 1)

export function roomsTotal(found: TapeRooms): RoomsTotal {
  const measured = found.rooms.flatMap((room) => (room.measurement ? [room.measurement] : []))
  const sum = (pick: (reading: (typeof measured)[number]) => number) => measured.reduce((total, reading) => total + pick(reading), 0)
  return {
    reading: measured.length > 0 ? { value: sum((r) => r.value), low: sum((r) => r.low), high: sum((r) => r.high), unit: 'm2' } : null,
    measured: measured.length,
    unmeasured: found.rooms.length - measured.length,
    estimated: measured.some((reading) => reading.provenance === 'vector_estimated'),
  }
}

export const readingText = (reading: ReadingNumbers, locale: string, withTolerance: (value: string, tolerance: string) => string) =>
  withTolerance(formatRounded(reading, locale), formatTolerance(reading, locale))

export interface RoomsCsvCopy {
  head: { room: string; area: string; low: string; high: string; basis: string; printed: string; agrees: string }
  yes: string
  no: string
  measuredConfirmed: string
  measuredEstimated: string
  notMeasured: string
}

const cell = (value: string): string => (/[",\n;]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)
const metres = (value: number): string => value.toFixed(3)

function basisOf(room: DetectedRoom, copy: RoomsCsvCopy): string {
  if (!room.measurement) return copy.notMeasured
  return room.measurement.provenance === 'vector_verified' ? copy.measuredConfirmed : copy.measuredEstimated
}

function agreesOf(room: DetectedRoom, copy: RoomsCsvCopy): string {
  const agrees = room.measurement?.printedCheck?.agrees
  return agrees === true ? copy.yes : agrees === false ? copy.no : ''
}

export function roomsCsv(found: TapeRooms, names: readonly string[], copy: RoomsCsvCopy): string {
  const { head } = copy
  const rows = found.rooms.map((room, index) => [
    names[index] ?? '',
    room.measurement ? metres(room.measurement.value) : '',
    room.measurement ? metres(room.measurement.low) : '',
    room.measurement ? metres(room.measurement.high) : '',
    basisOf(room, copy),
    room.printedArea ?? '',
    agreesOf(room, copy),
  ])
  const lines = [[head.room, head.area, head.low, head.high, head.basis, head.printed, head.agrees], ...rows]
  return `\uFEFF${lines.map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`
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
