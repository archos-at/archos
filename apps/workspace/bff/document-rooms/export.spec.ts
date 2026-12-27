/**
 * @vitest-environment node
 */
import ExcelJS from 'exceljs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/server', () => ({ getLocale: vi.fn(async () => 'de') }))

import { roomListExport as de } from '@/i18n/dictionaries/de/room-list-export'
import { roomListExport as en } from '@/i18n/dictionaries/en/room-list-export'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { renderRoomListWorkbook, roomListFile, roomListRows, roomListTotals, type RoomList } from './export'
import { roomTotals } from './room-facts'
import type { RoomPageView, RoomView } from './wire'

type Place = [number, number]

const SQUARE: Place[] = [
  [0.1, 0.1],
  [0.3, 0.1],
  [0.3, 0.3],
  [0.1, 0.3],
]

const measurement = (value: number, overrides: Partial<TapeMeasurement> = {}): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.25,
  high: value + 0.25,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  printedCheck: null,
  verdict: null,
  reasons: [],
  points: SQUARE,
  ...overrides,
})

const room = (overrides: Partial<RoomView> = {}): RoomView => ({
  id: 'room-1',
  page: 1,
  label: '1.01',
  name: 'Klasse',
  use: null,
  points: SQUARE,
  labelAt: [0.2, 0.2],
  method: 'walls',
  alternative: [],
  stamp: ['1.01'],
  printedArea: '24,10 m²',
  stampsInside: 1,
  measurement: measurement(24.104),
  noNumber: null,
  revision: 1,
  correction: null,
  ...overrides,
})

const page = (rooms: RoomView[], number = 1, stale = false): RoomPageView => ({
  page: number,
  state: 'read',
  stale,
  scales: [],
  read: true,
  capped: false,
  reason: null,
  readAt: '2026-12-10T09:00:00.000Z',
  retryAt: null,
  rooms,
})

const list = (pages: RoomPageView[]): RoomList => ({ pages, version: 3, storeys: new Map([[1, 'Erdgeschoss']]) })

const AREA = 4
const STAMP_CHECK = 8
const SCALE = 9
const STATUS = 12

describe('the room list', () => {
  it('gives each room its storey, area with the interval, the stamp as a number, its check, the scale, the basis and the version', () => {
    expect(roomListRows(list([page([room()])]), en)).toEqual([
      ['Erdgeschoss', 1, '1.01', 'Klasse', 24.1, 23.85, 24.35, 24.1, 'agrees', '1:100 confirmed', 'from the walls', 3, null],
    ])
  })

  it('names a deviation from the stamp, an outline in doubt, a correction and a room it could not measure', () => {
    const rows = roomListRows(
      list([
        page([
          room({ measurement: measurement(26.3), method: 'weights', alternative: SQUARE }),
          room({
            correction: {
              id: 'c',
              by: 'user_1',
              byName: null,
              at: '2026-12-10T10:00:00.000Z',
              carried: false,
            },
          }),
          room({
            points: [],
            measurement: null,
            noNumber: { code: 'no_room', reason: 'open', remedy: '', scaleState: 'uncalibrated', candidates: [] },
          }),
        ]),
      ]),
      de
    )
    expect(rows.map((row) => [row[AREA], row[STAMP_CHECK], row[SCALE], row[10]])).toEqual([
      [26.3, 'weicht ab', '1:100 bestätigt', 'aus den Strichstärken, unsicher'],
      [24.1, 'stimmt', '1:100 bestätigt', 'korrigiert'],
      ['nicht gemessen', null, 'nicht gesetzt', 'Wände schließen nicht'],
    ])
  })

  it('judges the stamp by how the stamp is rounded, not by how wide the measured interval is', () => {
    const wide = (value: number, printedArea: string) =>
      room({ printedArea, measurement: measurement(value, { low: value - 1.2, high: value + 1.2, scaleState: 'estimated' }) })
    const rows = roomListRows(list([page([wide(24.104, '24,10 m²'), wide(24.2, '24,10 m²'), wide(24.14, '24,1 m²'), wide(24.2, 'ca. 24 m²')])]), de)
    expect(rows.map((row) => [row[7], row[STAMP_CHECK]])).toEqual([
      [24.1, 'stimmt'],
      [24.1, 'weicht ab'],
      [24.1, 'stimmt'],
      ['ca. 24 m²', null],
    ])
  })

  it('reads a stamp with dot-grouped thousands as one number', () => {
    const hall = room({ printedArea: '1.234,56 m²', measurement: measurement(1234.56) })
    const plain = room({ printedArea: '120.50 m²', measurement: measurement(120.5) })
    const rows = roomListRows(list([page([hall, plain])]), de)
    expect(rows.map((row) => [row[7], row[STAMP_CHECK]])).toEqual([
      [1234.56, 'stimmt'],
      [120.5, 'stimmt'],
    ])
  })

  it('writes the scale in the reader’s locale', () => {
    const odd = room({ measurement: measurement(24.104, { scaleRatio: 101.27 }) })
    expect(roomListRows(list([page([odd])]), de)[0][SCALE]).toBe('1:101,3 bestätigt')
    expect(roomListRows(list([page([odd])]), en)[0][SCALE]).toBe('1:101.3 confirmed')
  })

  it('marks the rooms of a page whose scale changed since the read, leaves their areas empty and out of the total', () => {
    const pages = [page([room()]), page([room({ page: 2, label: '2.01' })], 2, true)]
    const rows = roomListRows(list(pages), de)
    expect(rows[1].slice(AREA, STAMP_CHECK + 1)).toEqual([null, null, null, 24.1, null])
    expect(rows[1][STATUS]).toBe('veraltet: Maßstab geändert')
    expect(roomListTotals(list(pages), de).map((row) => [row[3], row[AREA]])).toEqual([['Summe, Räume: 1', 24.1]])
  })

  it('counts as without an area what the view counts: no outdoor room, no room of a page whose scale changed', () => {
    const pages = [
      page([room(), room({ label: '1.02', measurement: null }), room({ label: null, name: null, use: 'balcony', measurement: null })]),
      page([room({ page: 2, label: '2.01' })], 2, true),
    ]
    expect(roomListTotals(list(pages), de).map((row) => row[3])).toEqual(['Summe, Räume: 1', 'Räume ohne Fläche: 1'])
  })

  it('adds as many rooms as the view says it adds, beside a page whose scale changed', () => {
    const pages = [
      page([room(), room({ label: '1.02', measurement: measurement(31.4) })]),
      page([room({ page: 2, label: '2.01' })], 2, true),
    ]
    expect(roomTotals(pages).measured).toBe(2)
    expect(roomListTotals(list(pages), de).map((row) => [row[3], row[AREA]])).toEqual([['Summe, Räume: 2', 55.5]])
  })

  it('writes no sum where no room has an area, only how many rooms are without one', () => {
    const pages = [
      page([
        room({ measurement: null }),
        room({ label: '1.02', measurement: null }),
        room({ label: null, name: null, use: 'balcony', measurement: null }),
      ]),
    ]
    expect(roomListTotals(list(pages), de).map((row) => [row[3], row[AREA]])).toEqual([['Räume ohne Fläche: 2', null]])
  })

  it('totals balconies, loggias and terraces apart from the rooms, and sums the areas as they are shown', () => {
    const pages = [
      page([
        room({ measurement: measurement(10.004) }),
        room({ label: '1.02', measurement: measurement(10.004) }),
        room({ label: '1.03', name: 'Loggia', measurement: measurement(4.5) }),
        room({ label: null, name: null, use: 'balcony', measurement: measurement(3.25) }),
      ]),
    ]
    expect(roomListRows(list(pages), de).map((row) => row[STATUS])).toEqual([null, null, 'nicht in der Summe', 'nicht in der Summe'])
    expect(roomListTotals(list(pages), de).map((row) => [row[3], row[AREA]])).toEqual([
      ['Summe, Räume: 2', 20],
      ['Balkone, Loggien und Terrassen: 2', 7.75],
    ])
  })

  it('writes a workbook with a header, a row per room in page order, the totals, and numbers as numbers', async () => {
    const bytes = await renderRoomListWorkbook(
      list([page([room(), room({ label: '1.02', measurement: null })], 1), page([room({ page: 2, label: '2.01', measurement: measurement(10) })], 2)]),
      en
    )
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer)
    const sheet = workbook.getWorksheet('Rooms')
    expect(sheet?.getRow(1).getCell(AREA + 1).value).toBe('Area (m²)')
    expect([2, 3, 4].map((row) => sheet?.getRow(row).getCell(3).value)).toEqual(['1.01', '1.02', '2.01'])
    expect(sheet?.getRow(5).getCell(4).value).toBe('Total, rooms: 2')
    expect(sheet?.getRow(5).getCell(AREA + 1).value).toBe(34.1)
    expect(sheet?.getRow(6).getCell(4).value).toBe('Rooms without an area: 1')
    expect(sheet?.getRow(2).getCell(AREA + 1).numFmt).toBe('0.00')
    expect(sheet?.getRow(2).getCell(8).value).toBe(24.1)
  })

  it('writes a label that looks like a formula as text, never as a formula', async () => {
    const bytes = await renderRoomListWorkbook(list([page([room({ label: '=1+1', name: '=HYPERLINK("https://example.com")' })])]), en)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer)
    const row = workbook.getWorksheet('Rooms')?.getRow(2)
    for (const [column, text] of [
      [3, '=1+1'],
      [4, '=HYPERLINK("https://example.com")'],
    ] as const) {
      expect(row?.getCell(column).value).toBe(text)
      expect(row?.getCell(column).formula).toBeUndefined()
    }
  })

  it('names the file after the drawing and each storey in the reader’s language', async () => {
    const file = await roomListFile('EG_Grundriss.pdf', { pages: [page([room()])], version: 3, storeys: new Map([[1, 'upper_2']]) })
    expect(file.filename).toBe('EG_Grundriss Flächen.xlsx')
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(file.bytes.buffer as ArrayBuffer)
    const sheet = workbook.getWorksheet('Flächen')
    expect(sheet?.getRow(1).getCell(1).value).toBe('Geschoß')
    expect(sheet?.getRow(2).getCell(1).value).toBe('2. Obergeschoss')
    expect(sheet?.getRow(2).getCell(12).value).toBe(3)
  })
})
