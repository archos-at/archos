import { getStroke } from 'perfect-freehand'
import { simplify } from 'points-on-curve'
import rough from 'roughjs'
import type { Drawable, Op as RoughOp, Options } from 'roughjs/bin/core'
import { arrowhead } from './arrowheads'
import { isClear } from './colours'
import type { Point, SceneElement } from './elements'
import type { Mark, Op } from './marks'

const generator = rough.generator()

const LOOP_CLOSES_WITHIN = 8
const PROPORTIONAL_RADIUS = 0.25
const ADAPTIVE_RADIUS = 32
const ADAPTIVE = 3
const ELBOW_RADIUS = 16
/** Hatching a shape this many page widths across would take more lines than anyone sees. */
const LARGEST_HATCHED = 5000

const isLinear = (element: SceneElement): boolean => element.type === 'line' || element.type === 'arrow'

export function isLoop(points: readonly Point[]): boolean {
  if (points.length < 3) return false
  const [first, last] = [points[0], points[points.length - 1]]
  return Math.hypot(first[0] - last[0], first[1] - last[1]) <= LOOP_CLOSES_WITHIN
}

function roughnessOf(element: SceneElement): number {
  const most = Math.max(element.width, element.height)
  const least = Math.min(element.width, element.height)
  const isBig = (least >= 20 && most >= 50) || (least >= 15 && element.roundness !== null && ['rectangle', 'line', 'diamond'].includes(element.type)) || (isLinear(element) && most >= 50)
  return isBig ? element.roughness : Math.min(element.roughness / (most < 10 ? 3 : 2), 2.5)
}

function optionsOf(element: SceneElement, keepsVertices = false): Options {
  const { strokeWidth, strokeStyle, type } = element
  const isSolid = strokeStyle !== 'dashed' && strokeStyle !== 'dotted'
  const isFilled = type !== 'arrow' && !isClear(element.backgroundColor) && (!isLinear(element) && type !== 'freedraw' ? true : isLoop(element.points))
  const isHuge = Math.max(element.width, element.height) > LARGEST_HATCHED
  return {
    seed: element.seed,
    strokeLineDash: isSolid ? undefined : strokeStyle === 'dashed' ? [8, 8 + strokeWidth] : [1.5, 6 + strokeWidth],
    disableMultiStroke: !isSolid,
    strokeWidth: isSolid ? strokeWidth : strokeWidth + 0.5,
    fillWeight: strokeWidth / 2,
    hachureGap: strokeWidth * 4,
    roughness: roughnessOf(element),
    stroke: element.strokeColor,
    preserveVertices: keepsVertices || element.roughness < 2,
    ...(isFilled && { fill: element.backgroundColor, fillStyle: isHuge ? 'solid' : element.fillStyle }),
    ...(type === 'ellipse' && { curveFitting: 1 }),
  }
}

function radiusFor(side: number, { roundness }: SceneElement): number {
  if (!roundness) return 0
  const most = roundness.type === ADAPTIVE ? (roundness.value ?? ADAPTIVE_RADIUS) : Infinity
  return Math.min(side * PROPORTIONAL_RADIUS, most)
}

function rectangle(element: SceneElement): Drawable {
  const { width: w, height: h } = element
  if (!element.roundness) return generator.rectangle(0, 0, w, h, optionsOf(element))
  const r = radiusFor(Math.min(w, h), element)
  const path = `M ${r} 0 L ${w - r} 0 Q ${w} 0, ${w} ${r} L ${w} ${h - r} Q ${w} ${h}, ${w - r} ${h} L ${r} ${h} Q 0 ${h}, 0 ${h - r} L 0 ${r} Q 0 0, ${r} 0`
  return generator.path(path, optionsOf(element, true))
}

function diamond(element: SceneElement): Drawable {
  const [middle, side] = [Math.floor(element.width / 2) + 1, Math.floor(element.height / 2) + 1]
  const { width: w, height: h } = element
  if (!element.roundness) return generator.polygon([[middle, 0], [w, side], [middle, h], [0, side]], optionsOf(element))
  const [v, u] = [radiusFor(middle, element), radiusFor(side, element)]
  const path =
    `M ${middle + v} ${u} L ${w - v} ${side - u} C ${w} ${side}, ${w} ${side}, ${w - v} ${side + u} ` +
    `L ${middle + v} ${h - u} C ${middle} ${h}, ${middle} ${h}, ${middle - v} ${h - u} ` +
    `L ${v} ${side + u} C 0 ${side}, 0 ${side}, ${v} ${side - u} ` +
    `L ${middle - v} ${u} C ${middle} 0, ${middle} 0, ${middle + v} ${u}`
  return generator.path(path, optionsOf(element, true))
}

function elbowed(points: readonly Point[]): string {
  const towards = (from: Point, to: Point): Point => {
    const far = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
    const by = Math.min(ELBOW_RADIUS, far / 2) / far
    return [from[0] + (to[0] - from[0]) * by, from[1] + (to[1] - from[1]) * by]
  }
  const corners = points.slice(1, -1).map((corner, index) => {
    const [enter, leave] = [towards(corner, points[index]), towards(corner, points[index + 2])]
    return `L ${enter.join(' ')} Q ${corner.join(' ')}, ${leave.join(' ')}`
  })
  return [`M ${points[0].join(' ')}`, ...corners, `L ${points[points.length - 1].join(' ')}`].join(' ')
}

const shaftOps = (drawable: Drawable): readonly RoughOp[] => (drawable.sets.find((set) => set.type === 'path') ?? drawable.sets[0])?.ops ?? []

function linear(element: SceneElement): Drawable[] {
  const { points } = element
  if (points.length < 2) return []
  const options = optionsOf(element)
  const shaft = element.isElbowed
    ? generator.path(elbowed(points), optionsOf(element, true))
    : element.roundness
      ? generator.curve(points, options)
      : options.fill
        ? generator.polygon(points, options)
        : generator.linearPath(points, options)
  if (element.type !== 'arrow') return [shaft]
  const ops = shaftOps(shaft)
  const heads = (['start', 'end'] as const).flatMap((position) => {
    const head = position === 'start' ? element.startArrowhead : element.endArrowhead
    return head ? arrowhead(generator, element, ops, position, head, options) : []
  })
  return [shaft, ...heads]
}

function drawn(ops: readonly RoughOp[]): Op[] {
  return ops.map(({ op, data }): Op => {
    if (op === 'bcurveTo') return ['C', data[0], data[1], data[2], data[3], data[4], data[5]]
    return [op === 'move' ? 'M' : 'L', data[0], data[1]]
  })
}

function marksOf({ sets, options, shape }: Drawable, opacity: number): Mark[] {
  return sets.map(({ type, ops }): Mark => {
    if (type === 'fillPath') return { ops: drawn(ops), fill: options.fill, evenOdd: shape === 'curve' || shape === 'polygon', opacity }
    if (type === 'fillSketch') return { ops: drawn(ops), stroke: options.fill, strokeWidth: options.fillWeight, opacity }
    return { ops: drawn(ops), stroke: options.stroke, strokeWidth: options.strokeWidth, dash: options.strokeLineDash, opacity }
  })
}

function penStroke(element: SceneElement): Op[] {
  const { points, pressures, simulatePressure } = element
  const input = simulatePressure ? points : points.length > 0 ? points.map(([x, y], index) => [x, y, pressures[index]]) : [[0, 0, 0.5]]
  const outline = getStroke(input, {
    simulatePressure,
    size: element.strokeWidth * 4.25,
    thinning: 0.6,
    smoothing: 0.5,
    streamline: 0.5,
    easing: (t) => Math.sin((t * Math.PI) / 2),
    last: element.isFinished,
  }) as Point[]
  if (outline.length === 0) return []
  const ops: Op[] = [['M', outline[0][0], outline[0][1]]]
  let from = outline[0]
  outline.forEach((over, index) => {
    const next = outline[(index + 1) % outline.length]
    const to: Point = [(over[0] + next[0]) / 2, (over[1] + next[1]) / 2]
    const pull = (end: Point, axis: 0 | 1) => end[axis] + (2 / 3) * (over[axis] - end[axis])
    ops.push(['C', pull(from, 0), pull(from, 1), pull(to, 0), pull(to, 1), to[0], to[1]])
    from = to
  })
  return [...ops, ['L', outline[0][0], outline[0][1]], ['Z']]
}

function freehand(element: SceneElement, opacity: number): Mark[] {
  const filled = isLoop(element.points) ? marksOf(generator.curve(simplify(element.points, 0.75) as Point[], { ...optionsOf(element), stroke: 'none' }), opacity) : []
  return [...filled, { ops: penStroke(element), fill: element.strokeColor, opacity }].filter((mark) => mark.stroke !== 'none')
}

/** The strokes of a shape from its own top left corner, as Excalidraw draws them. */
export function strokesOf(element: SceneElement): Mark[] {
  const opacity = element.opacity / 100
  switch (element.type) {
    case 'rectangle':
      return marksOf(rectangle(element), opacity)
    case 'diamond':
      return marksOf(diamond(element), opacity)
    case 'ellipse':
      return marksOf(generator.ellipse(element.width / 2, element.height / 2, element.width, element.height, optionsOf(element)), opacity)
    case 'line':
    case 'arrow':
      return linear(element).flatMap((drawable) => marksOf(drawable, opacity))
    case 'freedraw':
      return freehand(element, opacity)
    default:
      return []
  }
}
