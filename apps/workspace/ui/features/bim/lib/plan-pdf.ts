import { HatchGenerator, TYPE_LINE_WEIGHTS, type Bounds2D, type Drawing2D, type Point2D, type SectionAxis } from '@ifc-lite/drawing-2d'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { PlanRoomLabel } from './plan-export'
import { clearSpot, labelObstacles } from './plan-label-spot'

const PAPERS = [
  { name: 'A4', widthMm: 297, heightMm: 210 },
  { name: 'A3', widthMm: 420, heightMm: 297 },
  { name: 'A2', widthMm: 594, heightMm: 420 },
  { name: 'A1', widthMm: 841, heightMm: 594 },
  { name: 'A0', widthMm: 1189, heightMm: 841 },
] as const
const SCALES = [100, 200, 500, 1000, 2000, 5000, 10000] as const
const MARGIN_MM = 15
const FOOTER_MM = 14
const PT_PER_MM = 72 / 25.4
const WEIGHT_MM = { cut: 0.5, symbol: 0.25, other: 0.18 } as const
const ROOM_NAME_PT = 7
const ROOM_AREA_PT = 6

export interface PlanSheet {
  paper: (typeof PAPERS)[number]
  scale: number
  /** Paper millimetres from the top left for a plan point, whose y runs south as paper y runs down. */
  place: (point: Point2D) => Point2D
}

/** The smallest landscape sheet that holds the plan at the largest of the usual scales, centred above the footer. */
export function planSheet(bounds: Bounds2D): PlanSheet {
  const width = bounds.max.x - bounds.min.x
  const depth = bounds.max.y - bounds.min.y
  for (const scale of SCALES) {
    const mmPerMetre = 1000 / scale
    const paper = PAPERS.find(
      (p) => width * mmPerMetre <= p.widthMm - 2 * MARGIN_MM && depth * mmPerMetre <= p.heightMm - 2 * MARGIN_MM - FOOTER_MM
    )
    if (!paper) continue
    const left = (paper.widthMm - width * mmPerMetre) / 2
    const top = MARGIN_MM + (paper.heightMm - 2 * MARGIN_MM - FOOTER_MM - depth * mmPerMetre) / 2
    return {
      paper,
      scale,
      place: (point) => ({ x: left + (point.x - bounds.min.x) * mmPerMetre, y: top + (point.y - bounds.min.y) * mmPerMetre }),
    }
  }
  throw new Error('plan larger than A0 at 1:10000')
}

export function onPaper(axis: SectionAxis): (point: Point2D) => Point2D {
  const flipX = axis === 'x'
  const flipY = axis !== 'y'
  return (point) => ({ x: flipX ? -point.x : point.x, y: flipY ? -point.y : point.y })
}

function boundsOnPaper(bounds: Bounds2D, paper: (point: Point2D) => Point2D): Bounds2D {
  const a = paper(bounds.min)
  const b = paper(bounds.max)
  return { min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) } }
}

export function winAnsi(text: string): string {
  return Array.from(text, (char) => {
    const code = char.codePointAt(0) ?? 0
    return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) ? char : '?'
  }).join('')
}

/** The Grundriss or Schnitt as a vector PDF at a true scale: cut walls filled and drawn heavy, everything beyond thin, doors with their swing. */
export async function planPdf(drawing: Drawing2D, title: string, rooms: readonly PlanRoomLabel[] = []): Promise<Uint8Array> {
  const paper = onPaper(drawing.config.plane.axis)
  const sheet = planSheet(boundsOnPaper(drawing.bounds, paper))
  const place = (point: Point2D) => sheet.place(paper(point))
  const document = await PDFDocument.create()
  document.setTitle(winAnsi(title))
  const page = document.addPage([sheet.paper.widthMm * PT_PER_MM, sheet.paper.heightMm * PT_PER_MM])
  const pageHeight = sheet.paper.heightMm * PT_PER_MM
  const toPage = (point: Point2D) => {
    const at = place(point)
    return { x: at.x * PT_PER_MM, y: pageHeight - at.y * PT_PER_MM }
  }
  for (const polygon of drawing.cutPolygons) {
    const rings = [polygon.polygon.outer, ...polygon.polygon.holes].filter((ring) => ring.length >= 3)
    const path = rings
      .map((ring) => ring.map((point, i) => { const at = place(point); return `${i ? 'L' : 'M'}${at.x * PT_PER_MM} ${at.y * PT_PER_MM}` }).join(' ') + ' Z')
      .join(' ')
    if (path) page.drawSvgPath(path, { x: 0, y: pageHeight, color: rgb(0.8, 0.8, 0.8), borderWidth: 0 })
  }
  for (const hatch of new HatchGenerator().generateHatches(drawing.cutPolygons, sheet.scale)) {
    for (const { line } of hatch.lines) stroke(page, toPage(line.start), toPage(line.end), hatch.pattern.lineWeight)
  }
  for (const line of drawing.lines) {
    if (line.visibility === 'hidden' || line.category === 'hidden') continue
    stroke(page, toPage(line.line.start), toPage(line.line.end), weightOf(line.ifcType, line.category === 'cut'))
  }
  for (const symbol of drawing.planSymbols ?? []) {
    for (const line of symbol.lines) stroke(page, toPage(line.start), toPage(line.end), WEIGHT_MM.symbol)
  }
  const font = await document.embedFont(StandardFonts.Helvetica)
  const obstacles = labelObstacles(drawing)
  const metresPerPt = sheet.scale / 1000 / PT_PER_MM
  for (const room of rooms) {
    const label = labelOf(font, room)
    const size = { width: (label.width + 4) * metresPerPt, height: (label.height + 2) * metresPerPt }
    drawLabel(page, font, toPage(clearSpot(room.at, room.span, size, obstacles)), label)
  }
  const caption = winAnsi(`${title} · 1:${Math.round(sheet.scale)}`)
  const size = 9
  page.drawText(caption, {
    x: (sheet.paper.widthMm - MARGIN_MM) * PT_PER_MM - font.widthOfTextAtSize(caption, size),
    y: MARGIN_MM * PT_PER_MM,
    size,
    font,
    color: rgb(0, 0, 0),
  })
  scaleBar(page, font, sheet)
  return document.save()
}

function labelOf(font: PDFFont, room: PlanRoomLabel) {
  const rows = [
    { text: winAnsi(room.name), size: ROOM_NAME_PT },
    ...(room.area ? [{ text: winAnsi(room.area), size: ROOM_AREA_PT }] : []),
  ]
  const width = Math.max(...rows.map((row) => font.widthOfTextAtSize(row.text, row.size)))
  const height = rows.reduce((sum, row) => sum + row.size * 1.2, 0)
  return { rows, width, height }
}

function drawLabel(page: PDFPage, font: PDFFont, at: { x: number; y: number }, { rows, width, height }: ReturnType<typeof labelOf>): void {
  const top = at.y + height / 2
  page.drawRectangle({ x: at.x - width / 2 - 2, y: top - height - 1, width: width + 4, height: height + 2, color: rgb(1, 1, 1) })
  let baseline = top
  for (const row of rows) {
    baseline -= row.size * 1.2
    page.drawText(row.text, { x: at.x - font.widthOfTextAtSize(row.text, row.size) / 2, y: baseline + row.size * 0.25, size: row.size, font, color: rgb(0, 0, 0) })
  }
}

const WEIGHT_BY_TYPE = new Map(Object.entries(TYPE_LINE_WEIGHTS).map(([type, weight]) => [type.toLowerCase(), weight]))

export function weightOf(ifcType: string | undefined, cut: boolean): number {
  const weight = WEIGHT_BY_TYPE.get((ifcType ?? '').toLowerCase())
  return (cut ? weight?.cut : weight?.projection) ?? (cut ? WEIGHT_MM.cut : WEIGHT_MM.other)
}

function stroke(page: PDFPage, start: { x: number; y: number }, end: { x: number; y: number }, weightMm: number): void {
  page.drawLine({ start, end, thickness: weightMm * PT_PER_MM, color: rgb(0, 0, 0) })
}

function scaleBar(page: PDFPage, font: Awaited<ReturnType<PDFDocument['embedFont']>>, sheet: PlanSheet): void {
  const metres = sheet.scale <= 100 ? 5 : sheet.scale <= 200 ? 10 : 25
  const lengthPt = (metres * 1000 / sheet.scale) * PT_PER_MM
  const x = MARGIN_MM * PT_PER_MM
  const y = MARGIN_MM * PT_PER_MM + 2
  page.drawLine({ start: { x, y }, end: { x: x + lengthPt, y }, thickness: 0.5, color: rgb(0, 0, 0) })
  for (const at of [0, 1]) {
    page.drawLine({ start: { x: x + at * lengthPt, y: y - 2 }, end: { x: x + at * lengthPt, y: y + 2 }, thickness: 0.5, color: rgb(0, 0, 0) })
  }
  page.drawText('0', { x: x - 2, y: y + 4, size: 7, font })
  page.drawText(`${metres} m`, { x: x + lengthPt - 6, y: y + 4, size: 7, font })
}
