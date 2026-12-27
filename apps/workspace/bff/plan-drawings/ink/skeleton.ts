import type { StoredElement } from '../wire'
import { elementOf, type Point, type SceneElement } from './elements'
import { lineHeightOf, widthOf } from './lettering'
import { around, type Box } from './marks'

const DEFAULT_SIDE = 100
const TEXT_PADDING = 5
const FRAME_PADDING = 10
const ARROW_TIP_GAP = 0.5
const ARROW_LABEL_SHARE = 0.7
const ARROW_LABEL_LEAST = 11

const numberIn = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined)

/** A skeleton written in shares of the page, in the scene's unit, the page width. */
function onPage(skeleton: StoredElement, aspect: number): StoredElement {
  const down = (value: unknown) => (numberIn(value) ?? 0) * aspect
  return {
    ...skeleton,
    y: down(skeleton.y),
    ...('height' in skeleton && { height: down(skeleton.height) }),
    ...(Array.isArray(skeleton.points) && { points: (skeleton.points as Point[]).map(([x, y]) => [x, y * aspect]) }),
  }
}

function brokenAt(line: string, most: number, width: (text: string) => number): string[] {
  if (width(line) <= most) return [line]
  const lines: string[] = []
  let current = ''
  const add = (part: string) => {
    if (/^\s$/.test(part) || width(current + part) <= most) {
      current += part
      return
    }
    if (current) lines.push(current.trimEnd())
    current = ''
    for (const letter of part) {
      if (current && width(current + letter) > most) {
        lines.push(current)
        current = ''
      }
      current += letter
    }
  }
  for (const part of line.split(/(\s)|(?<=-)/).filter(Boolean)) add(part)
  if (current) lines.push(current.trimEnd())
  return lines
}

interface Words {
  text: string
  width: number
  height: number
}

function measured(text: string, { fontFamily, fontSize }: Pick<SceneElement, 'fontFamily' | 'fontSize'>, most = Infinity): Words {
  const width = (line: string) => widthOf(line, fontFamily, fontSize)
  const lines = text.replace(/\r\n?/g, '\n').split('\n').flatMap((line) => brokenAt(line, most, width))
  return { text: lines.join('\n'), width: Math.max(...lines.map(width)), height: lines.length * fontSize * lineHeightOf(fontFamily) }
}

const INNER = { ellipse: { share: Math.SQRT1_2, inset: (1 - Math.SQRT1_2) / 2 }, diamond: { share: 0.5, inset: 0.25 }, rectangle: { share: 1, inset: 0 } }

const innerOf = (type: string) => INNER[type as keyof typeof INNER] ?? INNER.rectangle

function roomIn(shape: SceneElement): { width: number; height: number; x: number; y: number } {
  const { share, inset } = innerOf(shape.type)
  const inside = (side: number) => (share === 1 ? side : Math.round(side * share)) - 2 * TEXT_PADDING
  return {
    width: inside(shape.width),
    height: inside(shape.height),
    x: shape.x + TEXT_PADDING + shape.width * inset,
    y: shape.y + TEXT_PADDING + shape.height * inset,
  }
}

const sideAround = (inner: number, type: string): number => {
  const { share } = innerOf(type)
  const side = Math.ceil(inner) + 2 * TEXT_PADDING
  return share === 1 ? side : Math.round(side / share)
}

function middleOf(points: readonly Point[]): Point {
  const middle = points.length / 2
  if (points.length % 2 === 1) return points[Math.floor(middle)]
  const [a, b] = [points[middle - 1], points[middle]]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}

function spread(points: readonly Point[]): { width: number; height: number } {
  const across = (axis: 0 | 1) => Math.max(...points.map((point) => point[axis])) - Math.min(...points.map((point) => point[axis]))
  return { width: across(0), height: across(1) }
}

const placeOf = (free: number, side: string, start: string, end: string): number => (side === start ? 0 : side === end ? free : free / 2)

/** The words of a shape or an arrow as an element of their own; a shape too small for them grows. */
function labelOn(shape: SceneElement, label: StoredElement, index: number): SceneElement {
  const words = elementOf({ textAlign: 'center', strokeColor: shape.strokeColor, ...label, type: 'text' }, index)
  const verticalAlign = typeof label.verticalAlign === 'string' ? label.verticalAlign : 'middle'
  const element = { ...words, id: `${shape.id}-label`, containerId: shape.id, angle: shape.type === 'arrow' ? 0 : shape.angle }
  if (shape.type === 'arrow') {
    const said = measured(words.text, words, Math.max(ARROW_LABEL_SHARE * shape.width, words.fontSize * ARROW_LABEL_LEAST))
    const [x, y] = middleOf(shape.points)
    return { ...element, ...said, x: shape.x + x - said.width / 2, y: shape.y + y - said.height / 2 }
  }
  const said = measured(words.text, words, Math.max(0, roomIn(shape).width))
  const before = roomIn(shape)
  if (said.height > before.height) shape.height = sideAround(said.height, shape.type)
  if (said.width > before.width) shape.width = sideAround(said.width, shape.type)
  const room = roomIn(shape)
  return {
    ...element,
    ...said,
    x: room.x + placeOf(room.width - said.width, words.textAlign, 'left', 'right'),
    y: room.y + placeOf(room.height - said.height, verticalAlign, 'top', 'bottom'),
  }
}

function shapeOf(skeleton: StoredElement, index: number): SceneElement {
  const element = elementOf(skeleton, index)
  const side = skeleton.label ? 0 : DEFAULT_SIDE
  if (element.type === 'text') {
    const said = measured(element.text, element)
    return { ...element, ...said, x: element.x - (element.textAlign === 'center' ? said.width / 2 : element.textAlign === 'right' ? said.width : 0) }
  }
  if (element.type !== 'line' && element.type !== 'arrow') {
    return { ...element, width: numberIn(skeleton.width) === undefined ? side : element.width || DEFAULT_SIDE, height: numberIn(skeleton.height) === undefined ? side : element.height || DEFAULT_SIDE }
  }
  const points: Point[] = element.points.length > 0 ? element.points : [[0, 0], [element.width || DEFAULT_SIDE, element.height]]
  return { ...element, points, ...spread(points) }
}

function shortenedAtTips(points: readonly Point[]): Point[] {
  const out = points.map(([x, y]): Point => [x, y])
  const [first, last, before] = [out[0], out[out.length - 1], points[points.length - 2]]
  for (const axis of [0, 1] as const) {
    const way = Math.sign(points[points.length - 1][axis] - before[axis])
    if (way === 0) continue
    first[axis] = way * ARROW_TIP_GAP
    last[axis] -= way * ARROW_TIP_GAP
  }
  return out
}

const boxOf = (element: SceneElement): Box | null => {
  if (element.points.length === 0) return element
  const [xs, ys] = [element.points.map(([x]) => x), element.points.map(([, y]) => y)]
  return { x: element.x + Math.min(...xs), y: element.y + Math.min(...ys), width: element.width, height: element.height }
}

/** The elements Excalidraw's own `convertToExcalidrawElements` makes of a drawing written as skeletons. */
export function elementsOfSkeletons(skeletons: readonly StoredElement[], aspect: number): SceneElement[] {
  const placed = skeletons.map((skeleton) => onPage(skeleton, aspect))
  const shapes = placed.map(shapeOf)
  const elements = shapes.flatMap((shape, index) => {
    const label = placed[index].label as StoredElement | undefined
    const words = label ? [labelOn(shape, label, index)] : []
    if (shape.type === 'arrow' && shape.points.length > 1) shape.points = shortenedAtTips(shape.points)
    return [shape, ...words]
  })
  shapes.forEach((frame, index) => {
    if (frame.type !== 'frame') return
    const children = new Set(placed[index].children as string[])
    const held = elements.filter((element) => children.has(element.id) || (element.containerId !== null && children.has(element.containerId)))
    for (const element of held) element.frameId = frame.id
    const box = around(held.map(boxOf))
    if (!box) return
    Object.assign(frame, { x: box.x - FRAME_PADDING, y: box.y - FRAME_PADDING, width: box.width + 2 * FRAME_PADDING, height: box.height + 2 * FRAME_PADDING })
  })
  return elements
}
