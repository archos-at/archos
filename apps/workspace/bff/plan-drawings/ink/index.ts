import type { DrawingForm, StoredElement } from '../wire'
import { elementOf, type SceneElement } from './elements'
import { baselineIn, lineHeightOf, widthOf, written } from './lettering'
import { boxOfOps, movedAndTurned, type Box, type Ink, type Mark, type Matrix, type Op } from './marks'
import { strokesOf } from './shapes'
import { elementsOfSkeletons } from './skeleton'

const FRAME = { stroke: '#bbbbbb', strokeWidth: 2, radius: 8, name: '#999999', nameSize: 14, nameLine: 1.25, nameGap: 3 }
const HELVETICA = 2
const CURVE_STEPS = 12
/** Beyond this a drawing is no longer a drawing, and writing it would hold up everybody else. */
export const MAX_OPS = 2_000_000

export class TooMuchInk extends Error {}

/** The middle a line turns around: of the curve itself, not of its points. */
function middleOf(element: SceneElement, marks: readonly Mark[]): [number, number] {
  if (element.points.length === 0) return [element.width / 2, element.height / 2]
  const curved = element.roundness !== null && element.type !== 'freedraw' ? marks.find((mark) => mark.stroke === element.strokeColor)?.ops : undefined
  const path: Op[] = curved ? alongCurves(curved) : element.points.map(([x, y]) => ['L', x, y])
  const box = boxOfOps(path)
  return box ? [box.x + box.width / 2, box.y + box.height / 2] : [0, 0]
}

function alongCurves(ops: readonly Op[]): Op[] {
  let [px, py] = [0, 0]
  return ops.flatMap((op): Op[] => {
    if (op[0] === 'Z') return []
    const [sx, sy] = [px, py]
    ;[px, py] = op.slice(-2) as [number, number]
    if (op[0] !== 'C') return [['L', px, py]]
    const [, ax, ay, bx, by, ex, ey] = op
    return Array.from({ length: CURVE_STEPS + 1 }, (_, step): Op => {
      const t = step / CURVE_STEPS
      const u = 1 - t
      const at = (s: number, a: number, b: number, e: number) => u ** 3 * s + 3 * u * u * t * a + 3 * u * t * t * b + t ** 3 * e
      return ['L', at(sx, ax, bx, ex), at(sy, ay, by, ey)]
    })
  })
}

function letters(element: SceneElement): Mark[] {
  const line = element.fontSize * (element.lineHeight ?? lineHeightOf(element.fontFamily))
  const down = baselineIn(element.fontFamily, element.fontSize, line)
  const share = element.textAlign === 'center' ? 0.5 : element.textAlign === 'right' ? 1 : 0
  return element.text.replace(/\r\n?/g, '\n').split('\n').map((text, index): Mark => {
    const { width, ops } = written(text, element.fontFamily, element.fontSize)
    const start = (element.width - width) * share
    return { ops: moved(ops, start, index * line + down), fill: element.strokeColor, opacity: element.opacity / 100 }
  })
}

export const moved = (ops: readonly Op[], x: number, y: number): Op[] =>
  ops.map((op) => op.map((value, index) => (index === 0 ? value : (value as number) + (index % 2 === 1 ? x : y))) as unknown as Op)

export function roundedBox({ width: w, height: h }: Box, radius: number): Op[] {
  const r = Math.min(radius, w / 2, h / 2)
  const c = r * 0.4477
  return [
    ['M', r, 0], ['L', w - r, 0], ['C', w - c, 0, w, c, w, r],
    ['L', w, h - r], ['C', w, h - c, w - c, h, w - r, h],
    ['L', r, h], ['C', c, h, 0, h - c, 0, h - r],
    ['L', 0, r], ['C', 0, c, c, 0, r, 0], ['Z'],
  ]
}

function nameThatFits(name: string, width: number): string {
  const fits = (text: string) => widthOf(text, HELVETICA, FRAME.nameSize) <= width
  if (fits(name)) return name
  for (let end = name.length; end > 0; end--) if (fits(`${name.slice(0, end)}...`)) return `${name.slice(0, end)}...`
  return name
}

function frameInk(frame: SceneElement): Ink[] {
  const matrix: Matrix = [1, 0, 0, 1, frame.x, frame.y]
  const outline: Mark = { ops: roundedBox(frame, FRAME.radius), stroke: FRAME.stroke, strokeWidth: FRAME.strokeWidth, opacity: 1 }
  const line = FRAME.nameSize * FRAME.nameLine
  const { ops } = written(nameThatFits(frame.name ?? 'Frame', frame.width), HELVETICA, FRAME.nameSize)
  const name: Mark = { ops: moved(ops, 0, baselineIn(HELVETICA, FRAME.nameSize, line) - line - FRAME.nameGap), fill: FRAME.name, opacity: 1 }
  return [{ matrix, marks: [name, outline] }]
}

/** A drawing as strokes and letters, in the same places Excalidraw puts them, in thousandths of the page width. */
export function inkOf({ form, elements }: { form: DrawingForm; elements: readonly StoredElement[] }, aspect: number): Ink[] {
  const scene = (form === 'scene' ? elements.map(elementOf) : elementsOfSkeletons(elements, aspect)).filter((element) => !element.isDeleted)
  const byId = new Map(scene.map((element) => [element.id, element]))
  const wordsOn = new Map(scene.filter((element) => element.type === 'text' && element.containerId && byId.has(element.containerId)).map((words) => [words.containerId, words]))
  let ops = 0
  const inked = (element: SceneElement): Ink[] => {
    if (element.type === 'frame') return frameInk(element)
    const marks = element.type === 'text' ? letters(element) : strokesOf(element)
    ops += marks.reduce((sum, mark) => sum + mark.ops.length, 0)
    if (ops > MAX_OPS) throw new TooMuchInk()
    const frame = element.frameId ? byId.get(element.frameId) : undefined
    const words = element.type === 'arrow' || element.type === 'line' ? wordsOn.get(element.id) : undefined
    const matrix = movedAndTurned(element.x, element.y, element.angle, ...middleOf(element, marks))
    return [{ marks, matrix, ...(frame && { clip: frame }), ...(words && { gap: words }) }]
  }
  const isWordsOnShape = (element: SceneElement) => element.type === 'text' && wordsOn.get(element.containerId) === element
  return scene
    .filter((element) => !isWordsOnShape(element))
    .flatMap((element) => {
      const words = wordsOn.get(element.id)
      return [...inked(element), ...(words ? inked(words) : [])]
    })
}
