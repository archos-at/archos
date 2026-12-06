import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { RoomScheduleComparison } from '@/lib/documents/room-schedule-compare-wire'
import type { DetectedRoom, TapeMeasurement, TapeRooms } from '@/lib/drawing-tape/wire'
import { FILE, SHEET_HEIGHT, SHEET_WIDTH } from '../annotations/fixtures'

const SCHEDULE_ID = 'dev-room-schedule'
const SCHEDULE_NAME = 'Raumbuch_RG_Index-C.xlsx'

type Band = [number, number]
const TOP: Band = [320, 500]
const CORRIDOR: Band = [270, 320]
const BOTTOM: Band = [80, 270]

const ROOMS: ReadonlyArray<{ number: string; name: string; x: Band; y: Band; printed: number | null; listed: number | null }> = [
  { number: '1.01', name: 'Wohnen 1', x: [50, 190], y: TOP, printed: 31.36, listed: 31.4 },
  { number: '1.02', name: 'Wohnen 2', x: [190, 330], y: TOP, printed: 31.36, listed: 29.8 },
  { number: '1.03', name: 'Bad', x: [330, 450], y: TOP, printed: 26.88, listed: 26.9 },
  { number: '1.04', name: 'Technik', x: [450, 570], y: TOP, printed: null, listed: 26.9 },
  { number: '1.05', name: 'Gang', x: [50, 570], y: CORRIDOR, printed: 32.36, listed: 32.4 },
  { number: '1.06', name: 'Zimmer 1', x: [50, 190], y: BOTTOM, printed: 33.1, listed: 33.1 },
  { number: '1.07', name: 'Zimmer 2', x: [190, 330], y: BOTTOM, printed: 33.1, listed: 33.1 },
  { number: '1.08', name: 'Abstellraum', x: [330, 450], y: BOTTOM, printed: 28.37, listed: 28.4 },
  { number: '1.09', name: 'Stiege', x: [450, 570], y: BOTTOM, printed: 28.37, listed: null },
]

const share = (x: number, y: number): PagePoint => [+(x / SHEET_WIDTH).toFixed(5), +(1 - y / SHEET_HEIGHT).toFixed(5)]
const outline = ({ x, y }: { x: Band; y: Band }): PagePoint[] => [
  share(x[0], y[1]),
  share(x[1], y[1]),
  share(x[1], y[0]),
  share(x[0], y[0]),
]

export function roomNameAt([sx, sy]: PagePoint): string[] {
  const x = sx * SHEET_WIDTH
  const y = (1 - sy) * SHEET_HEIGHT
  const room = ROOMS.find((each) => x > each.x[0] && x < each.x[1] && y > each.y[0] && y < each.y[1])
  return room ? [room.number, room.name] : []
}

const areaText = (value: number) => `${value.toFixed(2).replace('.', ',')} m²`

export function detectedRooms(measured: (operation: string, points: PagePoint[]) => TapeMeasurement, scaled = true): TapeRooms {
  const rooms: DetectedRoom[] = ROOMS.map((room) => {
    const points = outline(room)
    const measurement = measured('area', points)
    const printedCheck = room.printed === null ? null : { text: areaText(room.printed), agrees: Math.abs(room.printed - measurement.value) < 0.3 }
    return {
      points,
      labelAt: share((room.x[0] + room.x[1]) / 2, (room.y[0] + room.y[1]) / 2),
      label: room.number,
      name: room.name,
      stamp: [room.number, room.name],
      printedArea: room.printed === null ? null : areaText(room.printed),
      stampsInside: 1,
      reading: null,
      ...(scaled ? { measurement: { ...measurement, printedCheck, room: [room.number, room.name] } } : {}),
    }
  })
  return { rooms, scales: scaled ? [{ ratio: 100, basis: 'scale_note' }] : [], capped: false, read: true, versionId: 'dev-version-3' }
}

const stampBox = (room: (typeof ROOMS)[number]): [number, number, number, number] => {
  const [left, top] = share(room.x[0] + 12, room.y[1] - 30)
  return [left, top, 60 / SHEET_WIDTH, 26 / SHEET_HEIGHT]
}

const planRoom = (room: (typeof ROOMS)[number]) => ({
  source: FILE.id,
  page: 1,
  box: stampBox(room),
  number: room.number,
  name: room.name,
  area: room.printed,
  area_text: room.printed === null ? null : areaText(room.printed),
  finish: null,
  lines: [room.number, room.name],
})

const row = (at: number, room: (typeof ROOMS)[number]) => ({
  row: at,
  sheet: 'Raumbuch',
  page: null,
  number: room.number,
  name: room.name,
  area: room.listed,
  area_text: room.listed === null ? null : areaText(room.listed),
  finish: null,
})

export function scheduleComparison(): RoomScheduleComparison {
  const listed = ROOMS.filter((room) => room.listed !== null)
  const compared = listed.map((room, index) => {
    const difference = room.printed === null || room.listed === null ? null : +(room.printed - room.listed).toFixed(2)
    const area = difference === null ? 'undecided' : Math.abs(difference) <= Math.max(0.05, (room.listed ?? 0) * 0.005) ? 'matches' : 'differs'
    const status = area === 'matches' ? 'matches' : area
    return {
      status,
      matched_by: 'number',
      checks: { number: 'matches', name: 'matches', area, finish: 'not_compared' },
      area_difference: difference,
      plan: planRoom(room),
      row: row(index + 4, room),
    }
  })
  const counts = { matches: 0, differs: 0, undecided: 0, only_in_plan: 1, only_in_schedule: 1 }
  for (const each of compared) counts[each.status as 'matches' | 'differs' | 'undecided'] += 1
  return {
    tolerance: { share: 0.005, floor_m2: 0.05 },
    columns: { number: 'Raum-Nr.', name: 'Bezeichnung', area: 'NGF' },
    ignored_columns: ['Soll-Fläche'],
    schedule_rows: listed.length + 1,
    counts,
    rooms: compared,
    only_in_plan: [planRoom(ROOMS[ROOMS.length - 1])],
    only_in_schedule: [{ ...row(14, ROOMS[0]), number: '1.10', name: 'Abstellraum 2', area: 4.2, area_text: '4,20 m²' }],
    ambiguous: [],
    unread: [{ source: FILE.id, page: 2, reason: 'no_printed_areas' }],
    documents: { [FILE.id]: FILE.filename, [SCHEDULE_ID]: SCHEDULE_NAME },
  } as unknown as RoomScheduleComparison
}

export const SCHEDULE_FILES = [
  { id: SCHEDULE_ID, filename: SCHEDULE_NAME },
  { id: 'dev-area-list', filename: 'Flaechenaufstellung_Einreichung.pdf' },
]
