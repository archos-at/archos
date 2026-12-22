import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'
import { RECORDS_META_KEY } from '@/lib/agent-api/records-meta'

const point = z.tuple([z.number(), z.number()])
export type Point = z.infer<typeof point>
const rings = z.array(z.array(point))
export type Rings = z.infer<typeof rings>

const gap = z.object({ metres: z.number(), from: point, to: point })
const parcelSchema = z.object({ number: z.string(), areaM2: z.number(), rings, seat: point })
export type Parcel = z.infer<typeof parcelSchema>
const setbackSchema = gap.extend({ building: z.number(), neighbour: z.string() })
export type Setback = z.infer<typeof setbackSchema>

const planSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
  basis: z.enum(['graphic', 'surveyed', 'drawn']),
  parcels: z.array(parcelSchema),
  buildings: z.array(z.object({ number: z.number(), areaM2: z.number(), rings })),
  subject: z
    .object({
      number: z.string(),
      areaM2: z.number(),
      builtM2: z.number(),
      edges: z.array(z.object({ neighbour: z.string(), metres: z.number() })),
      setbacks: z.array(setbackSchema),
    })
    .nullable(),
  buildable: z.object({ areaM2: z.number().nullable(), rings, footprintLimitM2: z.number().nullable(), floorLimitM2: z.number().nullable() }).nullable(),
  distance: gap.nullable(),
})
export type SitePlan = z.infer<typeof planSchema>

export function planOfResult(result: Pick<CallToolResult, '_meta' | 'isError'>): SitePlan | null {
  if (result.isError) return null
  const records = result._meta?.[RECORDS_META_KEY] as { plan?: unknown } | undefined
  const parsed = planSchema.safeParse(records?.plan)
  return parsed.success ? parsed.data : null
}

export const textOfResult = (result: CallToolResult): string =>
  result.content.flatMap((item) => (item.type === 'text' ? [item.text] : [])).join('\n')

const askedSchema = z.object({
  setback_m: z.number().nullish().catch(null),
  setbacks: z.record(z.string(), z.number()).catch({}).default({}),
  between: z.array(z.string()).catch([]).default([]),
})
export type Asked = z.infer<typeof askedSchema>

export const askedOf = (input: Readonly<Record<string, unknown>> | null): Asked => askedSchema.parse(input ?? {})

/** Per neighbour the building that stands closest: the one a setback rule is about. */
export function nearestSetbacks(setbacks: readonly Setback[]): Setback[] {
  const nearest = new Map<string, Setback>()
  for (const setback of setbacks) {
    const held = nearest.get(setback.neighbour)
    if (!held || setback.metres < held.metres) nearest.set(setback.neighbour, setback)
  }
  return [...nearest.values()].sort((a, b) => a.metres - b.metres)
}

/** The setback asked for along this neighbour, null where none was. */
export const askedSetback = (asked: Asked, neighbour: string): number | null => asked.setbacks[neighbour] ?? asked.setback_m ?? null

const BAR_METRES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]
const BAR_PIXELS = 110

/** The longest round length that still fits a scale bar. */
export const barOf = (pixelsPerMetre: number): number => BAR_METRES.findLast((metres) => metres * pixelsPerMetre <= BAR_PIXELS) ?? BAR_METRES[0]

export function widthOf(shape: Rings): number {
  const xs = shape.flatMap((ring) => ring.map(([x]) => x))
  return xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs)
}

export const pathOf = (shape: Rings): string => shape.map((ring) => `M${ring.map((at) => at.join(' ')).join('L')}Z`).join('')

const NUMBER_PIXELS = 34
const NUMBER_HEIGHT = 22
const numberWidth = (parcel: Parcel): number => parcel.number.length * 8 + 10

export function parcelsWithRoomForNumber(plan: SitePlan, perMetre: number): Parcel[] {
  const isSubject = (parcel: Parcel) => parcel.number === plan.subject?.number
  const roomy = plan.parcels.filter((parcel) => isSubject(parcel) || widthOf(parcel.rings) * perMetre >= NUMBER_PIXELS)
  const placed: Parcel[] = []
  for (const parcel of roomy.sort((a, b) => Number(isSubject(b)) - Number(isSubject(a)))) {
    const covers = (other: Parcel) =>
      Math.abs(parcel.seat[0] - other.seat[0]) * perMetre < (numberWidth(parcel) + numberWidth(other)) / 2 && Math.abs(parcel.seat[1] - other.seat[1]) * perMetre < NUMBER_HEIGHT
    if (!placed.some(covers)) placed.push(parcel)
  }
  return placed
}
