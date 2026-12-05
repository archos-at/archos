// The engine stood in for /dev/drawing-tape: the annotations sheet's own lines as snap targets at 1:100, and a measure
// that answers from the same geometry, so every number on the page is the stand-in engine's, never the browser's.
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import { fixtureClient } from '../_fixtures/drawing-calibrate'
import type { AnnotationView } from '@/lib/annotations/types'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { DOORS, doorLines } from '../annotations/doors'
import { FILE, SHEET_HEIGHT, SHEET_WIDTH } from '../annotations/fixtures'
import { counted } from './fake-count'
import { SCHEDULE_FILES, detectedRooms, roomNameAt, scheduleComparison } from './fake-rooms'

const RATIO = 100
const METRES_PER_PT = (25.4 / 72 / 1000) * RATIO
const MPS: [number, number] = [SHEET_WIDTH * METRES_PER_PT, SHEET_HEIGHT * METRES_PER_PT]

type Line = [number, number, number, number]
const rect = (x: number, y: number, w: number, h: number): Line[] => [
  [x, y, x + w, y],
  [x + w, y, x + w, y + h],
  [x + w, y + h, x, y + h],
  [x, y + h, x, y],
]
const LINES: Line[] = [
  ...rect(50, 80, 520, 420),
  [50, 270, 570, 270],
  [50, 320, 570, 320],
  ...[190, 330, 450].flatMap((x): Line[] => [
    [x, 320, x, 500],
    [x, 80, x, 270],
  ]),
  ...rect(470, 110, 80, 140),
  ...Array.from({ length: 10 }, (_, step): Line => [470, 110 + step * 14, 550, 110 + step * 14]),
  ...rect(600, 40, 220, 70),
  ...DOORS.flatMap(doorLines),
]
const share = (x: number, y: number): PagePoint => [+(x / SHEET_WIDTH).toFixed(5), +(1 - y / SHEET_HEIGHT).toFixed(5)]

function crossings(): number[] {
  const out: number[] = []
  for (const [i, a] of LINES.entries()) {
    for (const b of LINES.slice(i + 1)) {
      const aH = a[1] === a[3]
      const bH = b[1] === b[3]
      if (aH === bH) continue
      const [h, v] = aH ? [a, b] : [b, a]
      const x = v[0]
      const y = h[1]
      const within = (lo: number, hi: number, at: number) => at >= Math.min(lo, hi) - 0.01 && at <= Math.max(lo, hi) + 0.01
      if (within(h[0], h[2], x) && within(v[1], v[3], y)) out.push(...share(x, y))
    }
  }
  return out
}

export const TAPE_TARGETS = {
  documentId: FILE.id,
  versionId: 'dev-version-3',
  page: 1,
  widthPt: SHEET_WIDTH,
  heightPt: SHEET_HEIGHT,
  widthMm: (SHEET_WIDTH * 25.4) / 72,
  heightMm: (SHEET_HEIGHT * 25.4) / 72,
  rotation: 0,
  scan: false,
  vertices: [...LINES.flatMap(([x0, y0, x1, y1]) => [...share(x0, y0), ...share(x1, y1)]), ...crossings()],
  segments: LINES.flatMap(([x0, y0, x1, y1]) => [...share(x0, y0), ...share(x1, y1)]),
  totalSegments: LINES.length,
  truncated: false,
  scales: [{ region: null, state: 'estimated' as const, source: 'scale_note' as const, metresPerShare: MPS, ratio: RATIO }],
}

const length = (points: readonly PagePoint[]) =>
  points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot((x - points[i][0]) * MPS[0], (y - points[i][1]) * MPS[1]), 0)
const area = (points: readonly PagePoint[]) =>
  Math.abs(
    points.reduce((sum, [x0, y0], i) => {
      const [x1, y1] = points[(i + 1) % points.length]
      return sum + x0 * MPS[0] * (y1 * MPS[1]) - x1 * MPS[0] * (y0 * MPS[1])
    }, 0) / 2
  )

export function measured(operation: string, points: PagePoint[]): TapeMeasurement {
  const isArea = operation === 'area'
  const value = isArea ? area(points) : length(points)
  const tolerance = isArea ? value * 0.006 : 0.03 + value * 0.002
  return {
    quantity: operation,
    value,
    unit: isArea ? 'm2' : 'm',
    low: value - tolerance,
    high: value + tolerance,
    provenance: 'vector_estimated',
    scaleState: 'estimated',
    scaleRatio: RATIO,
    printed: null,
    printedCheck: null,
    perimeter: isArea ? length([...points, points[0]]) : null,
    verdict: null,
    reasons: [],
    points,
  }
}

const WALLS_X = [50, 190, 330, 450, 570]
const BANDS_Y: [number, number][] = [
  [80, 270],
  [270, 320],
  [320, 500],
]

function roomAt([sx, sy]: PagePoint): PagePoint[] | null {
  const x = sx * SHEET_WIDTH
  const y = (1 - sy) * SHEET_HEIGHT
  const band = BANDS_Y.find(([low, high]) => y > low && y < high)
  if (!band || x <= WALLS_X[0] || x >= WALLS_X[WALLS_X.length - 1]) return null
  const corridor = band[0] === 270
  const left = corridor ? WALLS_X[0] : (WALLS_X.findLast((wall) => wall < x) ?? WALLS_X[0])
  const right = corridor ? WALLS_X[WALLS_X.length - 1] : (WALLS_X.find((wall) => wall > x) ?? WALLS_X[0])
  return [share(left, band[0]), share(right, band[0]), share(right, band[1]), share(left, band[1])]
}

const reading = ({ value, unit, low, high, provenance, scaleState, scaleRatio }: TapeMeasurement) => ({
  value,
  unit,
  low,
  high,
  provenance,
  scaleState,
  scaleRatio,
})

const seed = (shape: 'line' | 'polygon', body: string, points: PagePoint[]) => ({
  page: 1,
  shape,
  x: points[0][0],
  y: points[0][1],
  kind: 'hint' as const,
  body,
  mentions: [],
  points,
})

export const KEPT = [
  seed('line', 'Gangbreite', [share(250, 320), share(250, 270)]),
  seed('polygon', 'Zimmer 1', [share(50, 80), share(190, 80), share(190, 270), share(50, 270)]),
]

const withReading = (annotation: AnnotationView): AnnotationView =>
  annotation.points && annotation.points.length >= 2 && !annotation.reading
    ? { ...annotation, reading: reading(measured(annotation.shape === 'polygon' ? 'area' : 'distance', annotation.points)) }
    : annotation

async function measuredResponse(response: Response): Promise<Response> {
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return response
  const body = (await response.json()) as { annotation?: AnnotationView; annotations?: AnnotationView[] }
  return json(
    {
      ...body,
      ...(body.annotation ? { annotation: withReading(body.annotation) } : {}),
      ...(body.annotations ? { annotations: body.annotations.map(withReading), canMeasure: true } : {}),
    },
    response.status
  )
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const calibrations = fixtureClient([])
let calibrated = 0
const unscaled = () =>
  calibrated === 0 && typeof window !== 'undefined' && new URL(window.location.href).searchParams.get('scale') === 'none'
const CALIBRATED_SCALE = { ...TAPE_TARGETS.scales[0], state: 'verified' as const, source: 'calibration' as const }
const slowRead = () => typeof window !== 'undefined' && new URL(window.location.href).searchParams.get('slowRead') === '1'
const scanned = () => typeof window !== 'undefined' && new URL(window.location.href).searchParams.get('scan') === '1'
const NO_SCALE = {
  code: 'uncalibrated',
  reason: 'No scale is known for this part of the sheet.',
  remedy: 'Set the scale from a known length.',
  scaleState: null,
  candidates: [],
}

let seeded: Promise<unknown> | null = null

export const tapeFetch = (inner: typeof fetch) => {
  const root = `/api/documents/${FILE.id}`
  const seedOnce = () =>
    (seeded ??= Promise.all(
      KEPT.map((body) => inner(`${root}/annotations`, { method: 'POST', body: JSON.stringify(body) }))
    ))
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    if (url.startsWith(`${root}/calibrations`)) {
      await new Promise((resolve) => setTimeout(resolve, 200))
      if (method === 'GET') return json(await calibrations.list(FILE.id))
      if (url.endsWith('/withdraw')) {
        calibrated = Math.max(0, calibrated - 1)
        return json({ calibration: await calibrations.withdraw(FILE.id, url.split('/').at(-2) ?? '') })
      }
      calibrated += 1
      return json({ calibration: await calibrations.set(FILE.id, JSON.parse(String(init?.body))) })
    }
    if (url.startsWith(`${root}/snap-targets`)) {
      await new Promise((resolve) => setTimeout(resolve, 250))
      const scales = unscaled() ? [] : calibrated > 0 ? [CALIBRATED_SCALE] : TAPE_TARGETS.scales
      return json({ targets: { ...TAPE_TARGETS, scales, scan: scanned() } })
    }
    if (url.endsWith(`${root}/measure`) && method === 'POST') {
      const { operation, points, what } = JSON.parse(String(init?.body)) as { operation: string; points: PagePoint[]; what?: string }
      const readsPage = operation === 'count' && points.length === 0 && !what
      await new Promise((resolve) => setTimeout(resolve, readsPage && slowRead() ? 4000 : 450))
      if (operation === 'count') return json({ count: counted(points, what ?? null) })
      if (operation === 'rooms_detected') return json({ rooms: detectedRooms(measured, !unscaled() && !scanned()) })
      if (unscaled()) return json({ noNumber: NO_SCALE })
      if (operation === 'room') {
        const outline = roomAt(points[0])
        if (!outline) return json({ noNumber: { ...NO_SCALE, code: 'no_room', reason: 'no closed room was found' } })
        const area = measured('area', outline)
        const judgements = [
          { kind: 'annexes', count: 1, otherwise: area.value - 1.6, widestM: null },
          { kind: 'wide_openings', count: 1, otherwise: null, widestM: 1.45 },
        ]
        return json({ measurement: { ...area, room: roomNameAt(points[0]), judgements } })
      }
      return json({ measurement: measured(operation, points) })
    }
    if (url.endsWith(`${root}/rooms`) && method === 'POST') {
      await seedOnce()
      const { rooms } = JSON.parse(String(init?.body)) as { rooms: { index: number; body: string }[] }
      const outlines = detectedRooms(measured).rooms
      const created = await Promise.all(
        rooms.flatMap(({ index, body }) => {
          const points = outlines[index]?.points
          return points ? [inner(`${root}/annotations`, { method: 'POST', body: JSON.stringify(seed('polygon', body, points)) })] : []
        })
      )
      const ids = await Promise.all(created.map(async (response) => ((await response.json()) as { annotation: AnnotationView }).annotation.id))
      return json({ kept: ids.length, annotationIds: ids, skipped: [] })
    }
    if (url.startsWith('/api/documents?projectId=')) return json({ documents: SCHEDULE_FILES, nextCursor: null })
    if (url.includes('/room-schedule-compare') && method === 'POST') {
      await new Promise((resolve) => setTimeout(resolve, 600))
      return json(scheduleComparison())
    }
    if (!url.includes(`${root}/annotations`)) return inner(input, init)
    await seedOnce()
    return measuredResponse(await inner(input, init))
  }
}
