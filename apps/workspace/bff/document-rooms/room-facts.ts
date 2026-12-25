import type { RoomPageView, RoomTotals, RoomUse, RoomView } from './wire'

const OUTDOOR_USES: ReadonlySet<RoomUse | null> = new Set<RoomUse | null>(['balcony', 'terrace', 'outside'])
const OUTDOOR_NAME = /balkon|loggia|terrass|balcon|terrace/i
const PRINTED_AREA =
  /(?<!\d)(?<!\d[.,'’])(\d{1,3}(?:[.'’ \u00a0\u202f]\d{3})+|\d{1,5})[.,](\d{1,3})\s?(?:m²|m2|qm)/i
const SAME = 1e-9

export interface PrintedArea {
  value: number
  resolution: number
}

export const roundArea = (value: number): number => Math.round(value * 100) / 100

export function outdoor(room: Pick<RoomView, 'use' | 'name'>): boolean {
  return OUTDOOR_USES.has(room.use) || OUTDOOR_NAME.test(room.name ?? '')
}

export function printedArea(room: Pick<RoomView, 'printedArea'>): PrintedArea | null {
  const found = room.printedArea ? PRINTED_AREA.exec(room.printedArea) : null
  if (!found) return null
  const [text, whole, decimals] = found
  // Read two ways, so not read: "Büro 1 105,23" (room 1 or a thousand), "1.250" (a thousand or three decimals).
  const spaced = whole.includes(' ') && /[\p{L}\p{N}]\s*$/u.test(found.input.slice(0, found.index))
  const dotted = whole.length === 1 && decimals.length === 3 && text[1] === '.'
  if (spaced || dotted) return null
  return { value: Number(`${whole.replace(/\D/g, '')}.${decimals}`), resolution: 10 ** -decimals.length }
}

export function stampAgrees(area: number, stamp: PrintedArea): boolean {
  return Math.abs(roundArea(area) - stamp.value) <= stamp.resolution / 2 + SAME
}

export const NO_ROOM_TOTALS: RoomTotals = {
  pages: 0,
  rooms: 0,
  sum: 0,
  measured: 0,
  outdoorSum: 0,
  outdoorRooms: 0,
  withoutArea: 0,
  stamps: 0,
  stampsFit: 0,
}

/** The area of a room as a total counts it: none on a page whose scale changed since the read. */
export const countedArea = (
  room: Pick<RoomView, 'measurement'>,
  page: Pick<RoomPageView, 'stale'>
): number | null => (page.stale ? null : (room.measurement?.value ?? null))

/** What the pages read hold: the sum adds rounded areas as the Excel room list does, and outdoor areas stand apart. */
export function roomTotals(pages: readonly RoomPageView[]): RoomTotals {
  const read = pages.filter((page) => page.state === 'read')
  const lines = read.flatMap((page) =>
    page.rooms.map((room) => ({ room, area: countedArea(room, page), outdoor: outdoor(room), stale: page.stale }))
  )
  const measured = lines.flatMap((line) =>
    line.area === null ? [] : [{ ...line, area: line.area }]
  )
  const total = (picked: readonly { area: number }[]) =>
    roundArea(picked.reduce((sum, line) => sum + roundArea(line.area), 0))
  const stamped = measured.flatMap((line) => {
    const stamp = printedArea(line.room)
    return stamp ? [stampAgrees(line.area, stamp)] : []
  })
  return {
    pages: read.length,
    rooms: lines.length,
    sum: total(measured.filter((line) => !line.outdoor)),
    measured: measured.filter((line) => !line.outdoor).length,
    outdoorSum: total(measured.filter((line) => line.outdoor)),
    outdoorRooms: lines.filter((line) => line.outdoor).length,
    withoutArea: lines.filter((line) => line.area === null && !line.outdoor && !line.stale).length,
    stamps: stamped.length,
    stampsFit: stamped.filter(Boolean).length,
  }
}
