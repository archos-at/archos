import type { CadChangeRow } from '@/lib/cad/wire'
import { sameElement } from './plan-labels'
import type { PlanShape, Rise, StoryPlan } from './plan-shapes'

export interface HeightChange {
  type: string
  was: Rise
  becomes: Rise
  elements: number
  width: number
  storey: number | null
}

const SAME = 0.001
const MILLIMETRES = 1000

const longestSide = ({ points }: PlanShape): number =>
  Math.max(...points.map(([x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length]
    return Math.hypot(nextX - x, nextY - y)
  }))

const isLevel = (a: number, b: number): boolean => Math.abs(a - b) < SAME

const riseOf = ({ base, height }: PlanShape): Rise | null => (base === undefined || height === undefined ? null : { base, height })

function changeIn(shape: PlanShape, left: ReadonlyMap<string, PlanShape>, { height }: StoryPlan): HeightChange | null {
  const before = shape.guid ? left.get(sameElement(shape.guid)) : undefined
  const [was, becomes] = [shape.was ?? (before ? riseOf(before) : null), riseOf(shape)]
  if (shape.role !== 'changed' || !was || !becomes) return null
  if (isLevel(was.base, becomes.base) && isLevel(was.height, becomes.height)) return null
  return { type: shape.type, was, becomes, elements: 1, width: longestSide(shape), storey: height ?? null }
}

/** The heights that change, alike ones told once, the ones most elements get first. */
export function heightChanges(plans: readonly StoryPlan[], rows: readonly CadChangeRow[]): HeightChange[] {
  const kept = new Set(rows.flatMap(({ guid }) => (guid ? [sameElement(guid)] : [])))
  const alike = new Map<string, HeightChange>()
  for (const plan of plans) {
    const left = new Map(plan.shapes.flatMap((shape) => (shape.leftBy ? [[sameElement(shape.leftBy), shape] as const] : [])))
    for (const shape of plan.shapes) {
      const found = shape.guid && kept.has(sameElement(shape.guid)) ? changeIn(shape, left, plan) : null
      if (!found) continue
      const { type, was, becomes } = found
      const key = [type, ...[was.base, was.height, becomes.base, becomes.height].map((one) => Math.round(one * MILLIMETRES))].join(' ')
      const known = alike.get(key)
      alike.set(key, known ? { ...known, elements: known.elements + 1 } : found)
    }
  }
  return [...alike.values()].sort((a, b) => b.elements - a.elements)
}

export interface Edge {
  before: number
  after: number
}

export const edgesOf = ({ was, becomes }: HeightChange): { lower: Edge | null; upper: Edge | null } => {
  const edge = (before: number, after: number): Edge | null => (isLevel(before, after) ? null : { before, after })
  return { lower: edge(was.base, becomes.base), upper: edge(was.base + was.height, becomes.base + becomes.height) }
}
