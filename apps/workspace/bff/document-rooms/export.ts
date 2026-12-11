import 'server-only'
import ExcelJS from 'exceljs'
import type { Dictionary } from '@/i18n/dictionaries'
import { translatorFor } from '@/i18n/namespace'
import { dossierCopy } from '@/i18n/namespaces/dossier'
import { roomListExportCopy } from '@/i18n/namespaces/room-list-export'
import { getLocale } from '@/i18n/server'
import { interpolate } from '@/i18n/translate'
import { storeyLabel } from '@/lib/sheets/storey-label'
import { ROOM_LIST_MEDIA_TYPE, type RoomPageView, type RoomUse, type RoomView } from './wire'

export type RoomListCopy = Dictionary['roomListExport']

export interface RoomList {
  pages: readonly RoomPageView[]
  version: number | null
  storeys: ReadonlyMap<number, string>
}

type ColumnKey = keyof RoomListCopy['columns']
type Cell = string | number | null

interface Line {
  room: RoomView
  page: RoomPageView
  storey: string | null
  version: number | null
}

const AREA_FORMAT = '0.00'
const OUTDOOR_USES: ReadonlySet<RoomUse | null> = new Set<RoomUse | null>(['balcony', 'terrace', 'outside'])
const OUTDOOR_NAME = /balkon|loggia|terrass|balcon|terrace/i
const PRINTED_AREA = /(\d{1,3}(?:\.\d{3})+|\d{1,5})[.,](\d{1,3})\s?(?:m²|m2|qm)/i
const SAME = 1e-9

const round = (value: number) => Math.round(value * 100) / 100

export function outdoor(room: RoomView): boolean {
  return OUTDOOR_USES.has(room.use) || OUTDOOR_NAME.test(room.name ?? '')
}

function printed(room: RoomView): { value: number; resolution: number } | null {
  const found = room.printedArea ? PRINTED_AREA.exec(room.printedArea) : null
  return found ? { value: Number(`${found[1].replaceAll('.', '')}.${found[2]}`), resolution: 10 ** -found[2].length } : null
}

const measured = ({ room, page }: Line) => (page.stale ? null : room.measurement)

function area(line: Line, copy: RoomListCopy): Cell {
  if (line.page.stale) return null
  return line.room.measurement ? round(line.room.measurement.value) : copy.notMeasured
}

function bound(line: Line, side: 'low' | 'high'): Cell {
  const found = measured(line)
  return found ? round(found[side]) : null
}

function stampCheck(line: Line, copy: RoomListCopy): Cell {
  const found = measured(line)
  const stamp = printed(line.room)
  if (!found || !stamp) return null
  return Math.abs(round(found.value) - stamp.value) <= stamp.resolution / 2 + SAME ? copy.stampAgrees : copy.stampDiffers
}

function scale({ room }: Line, copy: RoomListCopy): Cell {
  const state = room.measurement?.scaleState ?? room.noNumber?.scaleState
  if (!state) return null
  const ratio = room.measurement?.scaleRatio
  const word = copy.scaleStates[state]
  if (!ratio) return word
  const number = new Intl.NumberFormat(copy.numberLocale, { maximumFractionDigits: 1, useGrouping: false })
  return `1:${number.format(ratio)} ${word}`
}

function outline({ room }: Line, copy: RoomListCopy): Cell {
  if (room.correction) return copy.outlines.corrected
  if (room.points.length === 0) return copy.outlines.open
  const method = room.method ? copy.outlines[room.method] : null
  return room.alternative.length > 0 ? [method, copy.outlines.doubt].filter(Boolean).join(', ') : method
}

function status(line: Line, copy: RoomListCopy): Cell {
  if (line.page.stale) return copy.status.stale
  return outdoor(line.room) ? copy.status.outdoor : null
}

const COLUMNS: ReadonlyArray<{ key: ColumnKey; value: (line: Line, copy: RoomListCopy) => Cell; width: number; area?: true }> = [
  { key: 'storey', value: (line) => line.storey, width: 10 },
  { key: 'page', value: (line) => line.room.page, width: 7 },
  { key: 'number', value: (line) => line.room.label, width: 10 },
  { key: 'name', value: (line) => line.room.name, width: 28 },
  { key: 'area', value: area, width: 12, area: true },
  { key: 'low', value: (line) => bound(line, 'low'), width: 11, area: true },
  { key: 'high', value: (line) => bound(line, 'high'), width: 11, area: true },
  { key: 'stamp', value: (line) => printed(line.room)?.value ?? line.room.printedArea, width: 13, area: true },
  { key: 'stampCheck', value: stampCheck, width: 14 },
  { key: 'scale', value: scale, width: 18 },
  { key: 'outline', value: outline, width: 24 },
  { key: 'version', value: (line) => line.version, width: 9 },
  { key: 'status', value: status, width: 26 },
]

function linesOf(list: RoomList): Line[] {
  return list.pages.flatMap((page) =>
    page.rooms.map((room) => ({ room, page, storey: list.storeys.get(page.page) ?? null, version: list.version }))
  )
}

export function roomListRows(list: RoomList, copy: RoomListCopy): Cell[][] {
  return linesOf(list).map((line) => COLUMNS.map((column) => column.value(line, copy)))
}

function sumRow(lines: readonly Line[], name: string): Cell[] {
  const sum = (side: 'value' | 'low' | 'high') => round(lines.reduce((total, line) => total + round(measured(line)?.[side] ?? 0), 0))
  return COLUMNS.map((column) => {
    if (column.key === 'name') return name
    if (column.key === 'area') return sum('value')
    if (column.key === 'low') return sum('low')
    if (column.key === 'high') return sum('high')
    return null
  })
}

export function roomListTotals(list: RoomList, copy: RoomListCopy): Cell[][] {
  const lines = linesOf(list)
  const inSum = lines.filter((line) => measured(line) && !outdoor(line.room))
  const outside = lines.filter((line) => measured(line) && outdoor(line.room))
  const without = lines.filter((line) => !measured(line)).length
  const note = (text: string) => COLUMNS.map((column) => (column.key === 'name' ? text : null))
  return [
    sumRow(inSum, interpolate(copy.total, { count: inSum.length })),
    ...(outside.length > 0 ? [sumRow(outside, interpolate(copy.outdoorTotal, { count: outside.length }))] : []),
    ...(without > 0 ? [note(interpolate(copy.withoutArea, { count: without }))] : []),
  ]
}

export async function renderRoomListWorkbook(list: RoomList, copy: RoomListCopy): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(copy.sheet, { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = COLUMNS.map((column) => ({ header: copy.columns[column.key], key: column.key, width: column.width }))
  for (const row of roomListRows(list, copy)) sheet.addRow(row)
  for (const row of roomListTotals(list, copy)) sheet.addRow(row).font = { bold: true }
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

export async function roomListFile(filename: string, list: RoomList): Promise<RoomListFile> {
  const locale = await getLocale()
  const copy = roomListExportCopy.messages[locale]
  const storeyWords = translatorFor(dossierCopy, locale)
  const storeys = new Map(
    [...list.storeys].flatMap(([page, code]) => {
      const label = storeyLabel(storeyWords, locale, code)
      return label ? [[page, label] as const] : []
    })
  )
  const name = filename.replace(/\.pdf$/i, '')
  return {
    filename: `${interpolate(copy.fileName, { name })}.xlsx`,
    mediaType: ROOM_LIST_MEDIA_TYPE,
    bytes: await renderRoomListWorkbook({ ...list, storeys }, copy),
  }
}
