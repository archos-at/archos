import type { CallToolResult } from '@modelcontextprotocol/client'
import { RECORDS_META_KEY } from '@/lib/agent-api/records-meta'
import type { SitePlan } from '@/features/mcp-apps/site-plan/plan-of-result'

type Point = [number, number]

const LOTS: Readonly<Record<string, Point[]>> = {
  '123/3': [[2, 8], [25, 5], [27, 46], [3, 48]],
  '123/4': [[25, 5], [49, 2], [52, 43], [27, 46]],
  '123/5': [[49, 2], [73, 0], [76, 41], [52, 43]],
  '1288': [[3, 48], [76, 41], [77, 50], [4, 57]],
  '130': [[4, 57], [40, 53.5], [41, 74], [5, 74]],
  '131/2': [[40, 53.5], [77, 50], [78, 74], [41, 74]],
}
const HOUSES: ReadonlyArray<{ lot: string; corners: Point[] }> = [
  { lot: '123/3', corners: [[8, 22], [20, 21], [21, 36], [9, 37]] },
  { lot: '123/4', corners: [[29, 19], [42, 17.5], [43.4, 32.5], [30.4, 34]] },
  { lot: '123/5', corners: [[57, 14], [68, 13], [69, 27], [58, 28]] },
  { lot: '130', corners: [[12, 62], [28, 60.5], [29, 72], [13, 73]] },
]
const SIZE = { width: 80, height: 74 }

const sides = (shape: readonly Point[]) => shape.map((from, index): [Point, Point] => [from, shape[(index + 1) % shape.length]])
const areaOf = (shape: readonly Point[]) => Math.abs(sides(shape).reduce((sum, [[ax, ay], [bx, by]]) => sum + ax * by - bx * ay, 0)) / 2
const middleOf = (shape: readonly Point[]): Point => [shape.reduce((sum, [x]) => sum + x, 0) / shape.length, shape.reduce((sum, [, y]) => sum + y, 0) / shape.length]
const round = (value: number) => Math.round(value * 100) / 100

function inwardOf([[ax, ay], [bx, by]]: [Point, Point]) {
  const length = Math.hypot(bx - ax, by - ay)
  const normal: Point = [-(by - ay) / length, (bx - ax) / length]
  return { length, normal, depth: ([x, y]: Point) => (x - ax) * normal[0] + (y - ay) * normal[1] }
}

function inset(lot: readonly Point[], by: number): Point[] {
  return sides(lot).reduce<Point[]>((kept, side) => {
    const { depth } = inwardOf(side)
    return sides(kept).flatMap(([from, to]) => {
      const [a, b] = [depth(from) - by, depth(to) - by]
      const crossing: Point = [from[0] + ((to[0] - from[0]) * a) / (a - b), from[1] + ((to[1] - from[1]) * a) / (a - b)]
      return [...(a >= 0 ? [from] : []), ...(a >= 0 !== b >= 0 ? [crossing] : [])]
    })
  }, [...lot])
}

const neighbourAcross = (lot: string, side: [Point, Point]) =>
  Object.entries(LOTS).find(([number, shape]) => number !== lot && Math.min(...sides(shape).map((other) => Math.abs(inwardOf(other).depth(middleOf(side))) + Math.max(0, Math.hypot(middleOf(other)[0] - middleOf(side)[0], middleOf(other)[1] - middleOf(side)[1]) - inwardOf(other).length / 2))) < 0.6)?.[0] ?? ''

function numberSeat(number: string, shape: readonly Point[]): Point {
  const [x, y] = middleOf(shape)
  return HOUSES.some((house) => house.lot === number) ? [x, (Math.min(...shape.map((corner) => corner[1])) * 2 + y) / 3] : [x, y]
}

function siteOf(args: Readonly<Record<string, unknown>>): SitePlan | null {
  const number = typeof args.parcel === 'string' ? args.parcel : null
  const lot = number ? LOTS[number] : null
  if (number && !lot) return null
  const setback = typeof args.setback_m === 'number' ? args.setback_m : null
  const own = HOUSES.flatMap((house, index) => (house.lot === number ? [{ ...house, building: index + 1 }] : []))
  const edges = lot ? sides(lot).map((side) => ({ side, neighbour: neighbourAcross(number as string, side), ...inwardOf(side) })) : []
  const builtM2 = own.reduce((sum, { corners }) => sum + areaOf(corners), 0)
  const rest = lot && setback !== null ? inset(lot, setback) : []
  return {
    ...SIZE,
    basis: 'graphic',
    parcels: Object.entries(LOTS).map(([lotNumber, shape]) => ({ number: lotNumber, areaM2: areaOf(shape), rings: [shape], seat: numberSeat(lotNumber, shape) })),
    buildings: HOUSES.map(({ corners }, index) => ({ number: index + 1, areaM2: areaOf(corners), rings: [corners] })),
    subject: lot
      ? {
          number: number as string,
          areaM2: areaOf(lot),
          builtM2,
          edges: [...new Set(edges.map(({ neighbour }) => neighbour))].map((neighbour) => ({ neighbour, metres: round(edges.reduce((sum, edge) => sum + (edge.neighbour === neighbour ? edge.length : 0), 0)) })),
          setbacks: own.flatMap(({ building, corners }) =>
            edges.map(({ neighbour, normal, depth }) => {
              const from = corners.reduce((best, corner) => (depth(corner) < depth(best) ? corner : best))
              const metres = depth(from)
              return { building, neighbour, metres: round(metres), from, to: [from[0] - normal[0] * metres, from[1] - normal[1] * metres] as Point }
            }),
          ),
        }
      : null,
    buildable:
      lot && args.operation === 'buildable'
        ? {
            areaM2: setback === null ? null : areaOf(rest),
            rings: rest.length > 2 ? [rest] : [],
            footprintLimitM2: typeof args.coverage_limit === 'number' ? args.coverage_limit * areaOf(lot) : null,
            floorLimitM2: typeof args.density_limit === 'number' ? args.density_limit * areaOf(lot) : null,
          }
        : null,
    distance: null,
  }
}

export function measuredSite(args: Readonly<Record<string, unknown>>): CallToolResult {
  const plan = siteOf(args)
  const text = plan ? 'Computed from the Katastralmappe as drawn.' : 'Undecidable: no such parcel in this file.'
  return { content: [{ type: 'text', text }], ...(plan ? { _meta: { [RECORDS_META_KEY]: { plan } } } : {}) }
}
