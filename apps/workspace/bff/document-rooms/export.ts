import 'server-only'
import ExcelJS from 'exceljs'
import type { Dictionary } from '@/i18n/dictionaries'
import { roomListExportCopy } from '@/i18n/namespaces/room-list-export'
import { getLocale } from '@/i18n/server'
import { interpolate } from '@/i18n/translate'
import { ROOM_LIST_MEDIA_TYPE, type RoomPageView, type RoomView } from './wire'

export type RoomListCopy = Dictionary['roomListExport']

type ColumnKey = keyof RoomListCopy['columns']
type Cell = string | number | null

const AREA_FORMAT = '0.00'

const round = (value: number) => Math.round(value * 100) / 100

function stampCheck(room: RoomView, copy: RoomListCopy): Cell {
  const agrees = room.measurement?.printedCheck?.agrees
  if (agrees === true) return copy.stampAgrees
  if (agrees === false) return copy.stampDiffers
  return null
}

function scale(room: RoomView, copy: RoomListCopy): Cell {
  const state = room.measurement?.scaleState ?? room.noNumber?.scaleState
  if (!state) return null
  const ratio = room.measurement?.scaleRatio
  const word = copy.scaleStates[state]
  return ratio ? `1:${round(ratio)} ${word}` : word
}

function outline(room: RoomView, copy: RoomListCopy): Cell {
  if (room.correction) return copy.outlines.corrected
  if (room.points.length === 0) return copy.outlines.open
  const method = room.method ? copy.outlines[room.method] : null
  return room.alternative.length > 0 ? [method, copy.outlines.doubt].filter(Boolean).join(', ') : method
}

const COLUMNS: ReadonlyArray<{ key: ColumnKey; value: (room: RoomView, copy: RoomListCopy) => Cell; width: number; area?: true }> = [
  { key: 'page', value: (room) => room.page, width: 7 },
  { key: 'number', value: (room) => room.label, width: 10 },
  { key: 'name', value: (room) => room.name, width: 28 },
  { key: 'area', value: (room, copy) => (room.measurement ? round(room.measurement.value) : copy.notMeasured), width: 12, area: true },
  { key: 'low', value: (room) => (room.measurement ? round(room.measurement.low) : null), width: 13, area: true },
  { key: 'high', value: (room) => (room.measurement ? round(room.measurement.high) : null), width: 13, area: true },
  { key: 'stamp', value: (room) => room.printedArea, width: 14 },
  { key: 'stampCheck', value: stampCheck, width: 14 },
  { key: 'scale', value: scale, width: 18 },
  { key: 'outline', value: outline, width: 24 },
]

export function roomListRows(pages: readonly RoomPageView[], copy: RoomListCopy): Cell[][] {
  return pages.flatMap((page) => page.rooms.map((room) => COLUMNS.map((column) => column.value(room, copy))))
}

export async function renderRoomListWorkbook(pages: readonly RoomPageView[], copy: RoomListCopy): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(copy.sheet, { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = COLUMNS.map((column) => ({ header: copy.columns[column.key], key: column.key, width: column.width }))
  const rooms = pages.flatMap((page) => page.rooms)
  for (const row of roomListRows(pages, copy)) sheet.addRow(row)
  const measured = rooms.flatMap((room) => (room.measurement ? [room.measurement] : []))
  const total = sheet.addRow(
    COLUMNS.map((column) => {
      if (column.key === 'name') return interpolate(copy.total, { count: rooms.length })
      if (column.key === 'area') return round(measured.reduce((sum, found) => sum + found.value, 0))
      if (column.key === 'low') return round(measured.reduce((sum, found) => sum + found.low, 0))
      if (column.key === 'high') return round(measured.reduce((sum, found) => sum + found.high, 0))
      return null
    })
  )
  total.font = { bold: true }
  COLUMNS.forEach((column, index) => {
    if (column.area) sheet.getColumn(index + 1).numFmt = AREA_FORMAT
  })
  sheet.getRow(1).font = { bold: true }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } }
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}

export interface RoomListFile {
  filename: string
  mediaType: string
  bytes: Uint8Array
}

export async function roomListFile(filename: string, pages: readonly RoomPageView[]): Promise<RoomListFile> {
  const copy = roomListExportCopy.messages[await getLocale()]
  const name = filename.replace(/\.pdf$/i, '')
  return {
    filename: `${interpolate(copy.fileName, { name })}.xlsx`,
    mediaType: ROOM_LIST_MEDIA_TYPE,
    bytes: await renderRoomListWorkbook(pages, copy),
  }
}
