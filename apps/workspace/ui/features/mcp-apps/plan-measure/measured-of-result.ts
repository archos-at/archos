import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'
import { MAX_MEASURE_POINTS, type MeasureShape } from '@/lib/annotations/measure-shapes'
import { measureResponseSchema, type DetectedRoom, type MeasureResponse, type TapeMeasurement } from '@/lib/drawing-tape/wire'
import type { PageBox } from '../host/page-excerpt'

export type Place = readonly [number, number]

/** `differs`: the drawing says something else than its own figure. `open`: nothing settled it. */
export type Tone = 'plain' | 'differs' | 'open'

export interface Mark {
  id: number
  points: readonly Place[]
  closed: boolean
  tone: Tone
}

export interface MeasuredPlace {
  documentId: string
  page: number
}

const inputSchema = z.object({ params: z.object({ id: z.string() }), body: z.object({ page: z.number().int().min(1) }) })

export function placeOfInput(input: Readonly<Record<string, unknown>> | null): MeasuredPlace | null {
  const parsed = inputSchema.safeParse(input)
  return parsed.success ? { documentId: parsed.data.params.id, page: parsed.data.body.page } : null
}

export function measuredOfResult(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): MeasureResponse | null {
  if (result.isError) return null
  const parsed = measureResponseSchema.safeParse(result.structuredContent)
  return parsed.success ? parsed.data : null
}

export const boxOf = (points: readonly Place[]): PageBox => {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

export const rectOf = ([x, y, w, h]: readonly [number, number, number, number]): Place[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
]

/** The shape a measurement is kept as; the measuring route names an area and a room the same. */
export function shapeOf({ unit, points }: Pick<TapeMeasurement, 'unit' | 'points'>): MeasureShape | null {
  if (points.length < 2 || points.length > MAX_MEASURE_POINTS) return null
  if (unit === 'm2') return points.length >= 3 ? 'polygon' : null
  return points.length === 2 ? 'line' : 'path'
}

export function toneOf(room: Pick<DetectedRoom, 'measurement'>): Tone {
  if (!room.measurement) return 'open'
  return room.measurement.printedCheck?.agrees === false ? 'differs' : 'plain'
}

const URGENCY: Readonly<Record<Tone, number>> = { differs: 0, open: 1, plain: 2 }

/** What the person has to look at first: rooms their own stamp contradicts, then rooms without a number. */
export const byUrgency = <Row extends { tone: Tone }>(rows: readonly Row[]): Row[] => rows.toSorted((one, other) => URGENCY[one.tone] - URGENCY[other.tone])

const STAMP_LINE = 0.016
const TAG_HEIGHT = 0.05

export interface TagSeat {
  at: Place
  seat: 'below' | 'above' | 'on'
}

export function tagSeatOf({ points, labelAt, stamp, printedArea }: Pick<DetectedRoom, 'points' | 'labelAt' | 'stamp' | 'printedArea'>): TagSeat {
  const lines = stamp.length + (printedArea ? 1 : 0)
  const [x, y] = labelAt
  if (lines === 0) return { at: [x, y], seat: 'on' }
  const half = (lines * STAMP_LINE) / 2
  const { y: top, h } = boxOf(points)
  return y + half + TAG_HEIGHT <= top + h ? { at: [x, y + half], seat: 'below' } : { at: [x, y - half], seat: 'above' }
}
