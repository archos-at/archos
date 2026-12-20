import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { DetectedRoom, TapeMeasurement, TapeRooms } from '@/lib/drawing-tape/wire'
import { SHEET_HEIGHT, SHEET_WIDTH } from '../annotations/fixtures'

type Band = [number, number]
const TOP: Band = [320, 500]
const CORRIDOR: Band = [270, 320]
const BOTTOM: Band = [80, 270]

const ROOMS: ReadonlyArray<{ number: string; name: string; x: Band; y: Band; printed: number | null }> = [
  { number: '1.01', name: 'Wohnen 1', x: [50, 190], y: TOP, printed: 31.36 },
  { number: '1.02', name: 'Wohnen 2', x: [190, 330], y: TOP, printed: 31.36 },
  { number: '1.03', name: 'Bad', x: [330, 450], y: TOP, printed: 26.88 },
  { number: '1.04', name: 'Technik', x: [450, 570], y: TOP, printed: null },
  { number: '1.05', name: 'Gang', x: [50, 570], y: CORRIDOR, printed: 32.36 },
  { number: '1.06', name: 'Zimmer 1', x: [50, 190], y: BOTTOM, printed: 33.1 },
  { number: '1.07', name: 'Zimmer 2', x: [190, 330], y: BOTTOM, printed: 33.1 },
  { number: '1.08', name: 'Abstellraum', x: [330, 450], y: BOTTOM, printed: 28.37 },
  { number: '1.09', name: 'Stiege', x: [450, 570], y: BOTTOM, printed: 28.37 },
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
