import 'server-only'
import { PDFDocument, type PDFPage, type PDFRef } from 'pdf-lib'
import { colourOf } from './ink/colours'
import { inkOf, moved, roundedBox } from './ink'
import { written } from './ink/lettering'
import { around, boxOfOps, type Box, type Ink, type Mark, type Matrix, type Op } from './ink/marks'
import { DRAWING_UNITS, type DrawingForm, type StoredElement } from './wire'

export interface PrintedDrawing {
  page: number
  form: DrawingForm
  elements: readonly StoredElement[]
  /** Who or what it is from, where it is not simply a colleague's on this version. */
  tag: string | null
  isOlder: boolean
}

const OLDER_OPACITY = 0.35
const PADDING = 4
const TAG = { font: 9, size: 8, height: 12, padding: 3, radius: 2 }
const BLACK = '#1b1b1a'
const WHITE = '#ffffff'
const FAR = 100_000

const rounded = (value: number): string => (Math.round(value * 1000) / 1000).toString()
const line = (...parts: (number | string)[]): string => parts.map((part) => (typeof part === 'number' ? rounded(part) : part)).join(' ')

const OPERATORS = { M: 'm', L: 'l', C: 'c', Z: 'h' } as const

const pathOf = (ops: readonly Op[]): string[] => ops.map(([op, ...numbers]) => line(...numbers, OPERATORS[op]))

const placed = (matrix: Matrix): string => `${matrix.map((value) => Number(value.toFixed(6))).join(' ')} cm`

type Shade = (opacity: number) => string

function markContent(mark: Mark, shade: Shade): string[] {
  const paint = mark.fill ?? mark.stroke
  if (paint === undefined || mark.ops.length === 0) return []
  const { red, green, blue, alpha } = colourOf(paint)
  const isFill = mark.fill !== undefined
  return [
    'q',
    `${shade(mark.opacity * alpha)} gs`,
    line(red, green, blue, isFill ? 'rg' : 'RG'),
    ...(isFill ? [] : [line(mark.strokeWidth ?? 1, 'w'), `[${(mark.dash ?? []).map(rounded).join(' ')}] 0 d`]),
    ...pathOf(mark.ops),
    isFill ? (mark.evenOdd ? 'f*' : 'f') : 'S',
    'Q',
  ]
}

const boxPath = ({ x, y, width, height }: Box): string => line(x, y, width, height, 're')

function inkContent({ marks, matrix, clip, gap }: Ink, shade: Shade): string[] {
  return [
    'q',
    ...(clip ? [boxPath(clip), 'W n'] : []),
    ...(gap ? [boxPath({ x: -FAR, y: -FAR, width: 2 * FAR, height: 2 * FAR }), boxPath(gap), 'W* n'] : []),
    placed(matrix),
    '1 J 1 j',
    ...marks.flatMap((mark) => markContent(mark, shade)),
    'Q',
  ]
}

const extentOf = (ink: readonly Ink[]): Box | null => {
  const box = around(ink.flatMap(({ marks, matrix }) => marks.map((mark) => boxOfOps(mark.ops, matrix))))
  return box && { x: box.x - PADDING, y: box.y - PADDING, width: box.width + 2 * PADDING, height: box.height + 2 * PADDING }
}

function tagInk(tag: string, box: Box, isOlder: boolean): Ink[] {
  const words = written(tag, TAG.font, TAG.size)
  const pill: Box = { x: 0, y: 0, width: words.width + 2 * TAG.padding, height: TAG.height }
  const outline = { stroke: BLACK, strokeWidth: 0.5, dash: [2, 2], opacity: 0.6 }
  const at: Matrix = [1, 0, 0, 1, box.x, isOlder ? box.y + box.height : box.y - TAG.height]
  const label: Ink = {
    matrix: at,
    marks: [
      { ops: roundedBox(pill, TAG.radius), fill: isOlder ? WHITE : BLACK, opacity: 1 },
      ...(isOlder ? [{ ops: roundedBox(pill, TAG.radius), ...outline }] : []),
      { ops: moved(words.ops, TAG.padding, TAG.height / 2 + TAG.size * 0.36), fill: isOlder ? BLACK : WHITE, opacity: 1 },
    ],
  }
  if (!isOlder) return [label]
  const frame = roundedBox(box, TAG.radius)
  return [{ matrix: [1, 0, 0, 1, box.x, box.y], marks: [{ ops: frame, stroke: WHITE, strokeWidth: 1.2, opacity: 0.7 }, { ops: frame, ...outline }] }, label]
}

interface Face {
  /** From thousandths of the shown page's width, y down, to the page as it is stored. */
  matrix: Matrix
  aspect: number
}

/** How a page is shown: its crop box, turned as its `Rotate` says. */
export function faceOf({ x, y, width, height }: Box, rotation: number): Face {
  const turn = ((rotation % 360) + 360) % 360
  const isSideways = turn === 90 || turn === 270
  const s = (isSideways ? height : width) / DRAWING_UNITS
  const aspect = isSideways ? width / height : height / width
  if (turn === 90) return { aspect, matrix: [0, s, s, 0, x, y] }
  if (turn === 180) return { aspect, matrix: [-s, 0, 0, s, x + width, y] }
  if (turn === 270) return { aspect, matrix: [0, -s, -s, 0, x + width, y + height] }
  return { aspect, matrix: [s, 0, 0, -s, x, y + height] }
}

function shownBox(page: PDFPage): Box {
  const [media, crop] = [page.getMediaBox(), page.getCropBox()]
  const [x, y] = [Math.max(media.x, crop.x), Math.max(media.y, crop.y)]
  const [right, top] = [Math.min(media.x + media.width, crop.x + crop.width), Math.min(media.y + media.height, crop.y + crop.height)]
  return right > x && top > y ? { x, y, width: right - x, height: top - y } : media
}

function drawOn(page: PDFPage, drawings: readonly PrintedDrawing[]): void {
  const { context } = page.doc
  const { matrix, aspect } = faceOf(shownBox(page), page.getRotation().angle)
  const shades = new Map<number, { key: string; ref: PDFRef }>()
  const shade: Shade = (opacity) => {
    const strength = Math.round(opacity * 100) / 100
    const known = shades.get(strength)
    if (known) return `/${known.key}`
    const made = { key: `DrawingShade${shades.size}`, ref: context.register(context.obj({ Type: 'ExtGState', CA: strength, ca: strength })) }
    shades.set(strength, made)
    return `/${made.key}`
  }
  const formOf = (content: readonly string[], box: Box, forms: Readonly<Record<string, PDFRef>> = {}): PDFRef =>
    context.register(
      context.flateStream(content.join('\n'), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [box.x, box.y, box.x + box.width, box.y + box.height],
        Resources: { ExtGState: Object.fromEntries([...shades.values()].map(({ key, ref }) => [key, ref])), XObject: forms },
        Group: { Type: 'Group', S: 'Transparency' },
      })
    )
  const layers = drawings.flatMap((drawing, index) => {
    const ink = inkOf(drawing, aspect)
    const box = extentOf(ink)
    if (!box) return []
    const form = formOf(ink.flatMap((one) => inkContent(one, shade)), box)
    return [{ drawing, box, form, key: `Drawing${index}` }]
  })
  if (layers.length === 0) return
  const content = [
    ...layers.map(({ drawing, key }) => `q ${shade(drawing.isOlder ? OLDER_OPACITY : 1)} gs /${key} Do Q`),
    ...layers.flatMap(({ drawing, box }) => (drawing.tag ? tagInk(drawing.tag, box, drawing.isOlder) : [])).flatMap((ink) => inkContent(ink, shade)),
  ]
  const all = formOf(content, { x: 0, y: 0, width: DRAWING_UNITS, height: DRAWING_UNITS * aspect }, Object.fromEntries(layers.map(({ key, form }) => [key, form])))
  page.node.normalize()
  page.node.wrapContentStreams(context.getPushGraphicsStateContentStream(), context.getPopGraphicsStateContentStream())
  const name = page.node.newXObject('Drawings', all).toString()
  page.node.addContentStream(context.register(context.flateStream(['q', placed(matrix), `${name} Do`, 'Q'].join('\n'))))
}

export async function withDrawings(pdf: Uint8Array, drawings: readonly PrintedDrawing[]): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false })
  document.getPages().forEach((page, index) => {
    const here = drawings.filter((drawing) => drawing.page === index + 1)
    if (here.length > 0) drawOn(page, here)
  })
  return document.save({ updateFieldAppearances: false })
}

const POINTS_PER_PICTURE = 842

export async function pageOfPicture(jpeg: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.create()
  const picture = await document.embedJpg(jpeg)
  const { width, height } = picture.scale(POINTS_PER_PICTURE / Math.max(picture.width, picture.height))
  document.addPage([width, height]).drawImage(picture, { x: 0, y: 0, width, height })
  return document.save()
}
