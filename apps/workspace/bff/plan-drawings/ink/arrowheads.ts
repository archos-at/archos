import type { RoughGenerator } from 'roughjs/bin/generator'
import type { Drawable, Op as RoughOp, Options } from 'roughjs/bin/core'
import type { Point, SceneElement } from './elements'

const SIZES: Readonly<Record<string, number>> = { arrow: 25, diamond: 12, diamond_outline: 12, crowfoot_many: 20, crowfoot_one: 20, crowfoot_one_or_many: 20 }
const ANGLES: Readonly<Record<string, number>> = { bar: 90, arrow: 20 }
const OTHER_SIZE = 15
const OTHER_ANGLE = 25
const PAPER = '#ffffff'

const turned = ([x, y]: Point, [cx, cy]: Point, angle: number): Point => {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return [(x - cx) * cos - (y - cy) * sin + cx, (x - cx) * sin + (y - cy) * cos + cy]
}

interface Tip {
  at: Point
  tail: Point
  length: number
}

/** Where an arrow ends and which way its last stretch comes in, read from the drawn curve. */
function tipOf(element: SceneElement, ops: readonly RoughOp[], position: 'start' | 'end', head: string): Tip | null {
  const index = position === 'start' ? 1 : ops.length - 1
  const curve = ops[index]?.data
  if (curve?.length !== 6) return null
  const [p1, p2, p3]: Point[] = [[curve[0], curve[1]], [curve[2], curve[3]], [curve[4], curve[5]]]
  const p0 = (ops[index - 1]?.data.slice(-2) as Point | undefined) ?? [0, 0]
  const near = (axis: 0 | 1) => 0.343 * p3[axis] + 0.441 * p2[axis] + 0.189 * p1[axis] + 0.027 * p0[axis]
  const at = position === 'start' ? p0 : p3
  const from: Point = [near(0), near(1)]
  const far = Math.hypot(at[0] - from[0], at[1] - from[1])
  if (far === 0) return null
  const points = position === 'end' ? element.points.slice(-2) : element.points.slice(0, 2)
  const stretch = points.length > 1 ? Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]) : 0
  const length = Math.min(SIZES[head] ?? OTHER_SIZE, stretch * (head.startsWith('diamond') ? 0.25 : 0.5))
  return { at, length, tail: [at[0] - ((at[0] - from[0]) / far) * length, at[1] - ((at[1] - from[1]) / far) * length] }
}

export function arrowhead(rough: RoughGenerator, element: SceneElement, shaft: readonly RoughOp[], position: 'start' | 'end', head: string, base: Options): Drawable[] {
  const tip = tipOf(element, shaft, position, head)
  if (!tip) return []
  const { at, tail, length } = tip
  const angle = ((ANGLES[head] ?? OTHER_ANGLE) * Math.PI) / 180
  const roughness = Math.min(1, base.roughness ?? 0)
  const solid: Options = {
    ...base,
    strokeLineDash: undefined,
    roughness,
    fill: head.endsWith('_outline') ? PAPER : element.strokeColor,
    fillStyle: 'solid',
  }
  const wings: [Point, Point] = [turned(tail, at, -angle), turned(tail, at, angle)]
  if (head === 'dot' || head === 'circle' || head === 'circle_outline') {
    return [rough.circle(at[0], at[1], length + element.strokeWidth - 2, { ...solid, roughness: Math.min(0.5, roughness) })]
  }
  if (head.startsWith('triangle')) return [rough.polygon([at, ...wings, at], solid)]
  if (head.startsWith('diamond')) {
    const back: Point = [at[0] + 2 * (tail[0] - at[0]), at[1] + 2 * (tail[1] - at[1])]
    return [rough.polygon([at, wings[0], back, wings[1], at], solid)]
  }
  const dotted = element.strokeStyle === 'dotted'
  const lines: Options = { ...base, roughness, strokeLineDash: dotted ? [1.5, 4 + element.strokeWidth] : undefined }
  const line = (a: Point, b: Point) => rough.line(a[0], a[1], b[0], b[1], lines)
  if (!head.startsWith('crowfoot')) return wings.map((wing) => line(wing, at))
  const toes: [Point, Point] = [turned(at, tail, -angle), turned(at, tail, angle)]
  return [...(head === 'crowfoot_one' ? [] : toes.map((toe) => line(toe, tail))), ...(head === 'crowfoot_many' ? [] : [line(wings[0], wings[1])])]
}
