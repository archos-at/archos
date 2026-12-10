/**
 * @vitest-environment node
 */
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { roomListExport as de } from '@/i18n/dictionaries/de/room-list-export'
import { roomListExport as en } from '@/i18n/dictionaries/en/room-list-export'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { renderRoomListWorkbook, roomListRows } from './export'
import type { RoomPageView, RoomView } from './wire'

type Place = [number, number]

const SQUARE: Place[] = [
  [0.1, 0.1],
  [0.3, 0.1],
  [0.3, 0.3],
  [0.1, 0.3],
]

const measurement = (value: number, agrees: boolean | null = null): TapeMeasurement => ({
  quantity: 'area',
  value,
  unit: 'm2',
  low: value - 0.25,
  high: value + 0.25,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  printedCheck: agrees === null ? null : { text: '24,10 m²', agrees },
  verdict: null,
  reasons: [],
  points: SQUARE,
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
  measurement: measurement(24.104, true),
  noNumber: null,
  revision: 1,
  correction: null,
  ...overrides,
})

const page = (rooms: RoomView[], number = 1): RoomPageView => ({
  page: number,
  state: 'read',
  stale: false,
  scales: [],
  read: true,
  capped: false,
  reason: null,
  readAt: '2026-12-10T09:00:00.000Z',
  rooms,
})

describe('the room list', () => {
  it('gives each room its area with the interval, the stamp check, the scale and where its outline came from', () => {
    expect(roomListRows([page([room()])], en)).toEqual([[1, '1.01', 'Klasse', 24.1, 23.85, 24.35, '24,10 m²', 'agrees', '1:100 confirmed', 'from the walls']])
  })

  it('names a deviation from the stamp, an outline in doubt, a correction and a room it could not measure', () => {
    const rows = roomListRows(
      [
        page([
          room({ measurement: measurement(26.3, false), method: 'weights', alternative: SQUARE }),
          room({ correction: { id: 'c', by: 'user_1', at: '2026-12-10T10:00:00.000Z', carried: false } }),
          room({
            points: [],
            measurement: null,
            noNumber: { code: 'no_room', reason: 'open', remedy: '', scaleState: 'uncalibrated', candidates: [] },
          }),
        ]),
      ],
      de
    )
    expect(rows.map((row) => [row[3], row[7], row[8], row[9]])).toEqual([
      [26.3, 'weicht ab', '1:100 bestätigt', 'aus den Strichstärken, unsicher'],
      [24.1, 'stimmt', '1:100 bestätigt', 'korrigiert'],
      ['nicht gemessen', null, 'nicht gesetzt', 'Wände schließen nicht'],
    ])
  })

  it('writes a workbook with a header, a row per room in page order and a total of the measured areas', async () => {
    const bytes = await renderRoomListWorkbook(
      [page([room(), room({ label: '1.02', measurement: null })], 1), page([room({ page: 2, label: '2.01', measurement: measurement(10) })], 2)],
      en
    )
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(bytes.buffer as ArrayBuffer)
    const sheet = workbook.getWorksheet('Rooms')
    expect(sheet?.getRow(1).getCell(4).value).toBe('Area (m²)')
    expect([2, 3, 4].map((row) => sheet?.getRow(row).getCell(2).value)).toEqual(['1.01', '1.02', '2.01'])
    const total = sheet?.getRow(5)
    expect(total?.getCell(3).value).toBe('Total, rooms: 3')
    expect(total?.getCell(4).value).toBe(34.1)
    expect(sheet?.getRow(2).getCell(4).numFmt).toBe('0.00')
  })
})
