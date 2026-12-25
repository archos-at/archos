import type { AnswerCard } from '@/shared/cards/schemas'
import { assemblePdf, pdfString } from './sample-pdf'

export const PLAN_WIDTH = 1190
export const PLAN_HEIGHT = 842

export type PlanIssue = 'C' | 'D'

type Box = readonly [x: number, y: number, w: number, h: number]

const POCHE = 0.24
const FURNITURE = 0.62

/** A storey of four flats, measured from the sheet's top left like the boxes a comparison finds. */
class Sheet {
  private readonly ops: string[] = []

  private y(value: number): string {
    return (PLAN_HEIGHT - value).toFixed(2)
  }

  private ink(stroke: number, fill = stroke): void {
    this.ops.push(`${stroke} G ${fill} g`)
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.6, tone = 0): void {
    this.ink(tone)
    this.ops.push(`${width} w ${x1} ${this.y(y1)} m ${x2} ${this.y(y2)} l S`)
  }

  frame([x, y, w, h]: Box, width = 0.6, tone = 0): void {
    this.ink(tone)
    this.ops.push(`${width} w ${x} ${this.y(y + h)} ${w} ${h} re S`)
  }

  fill([x, y, w, h]: Box, tone: number): void {
    this.ink(tone)
    this.ops.push(`${x} ${this.y(y + h)} ${w} ${h} re f`)
  }

  private quarter(cx: number, cy: number, radius: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): string {
    const k = 0.5523 * radius
    const at = (x: number, y: number): string => `${x.toFixed(2)} ${this.y(y)}`
    return (
      `${at(cx + ax * radius, cy + ay * radius)} m ` +
      `${at(cx + ax * radius + bx * k, cy + ay * radius + by * k)} ${at(cx + bx * radius + ax * k, cy + by * radius + ay * k)} ${at(cx + bx * radius, cy + by * radius)} c S`
    )
  }

  circle(cx: number, cy: number, radius: number, tone = FURNITURE): void {
    this.ink(tone)
    const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const
    sides.forEach((from, index) => this.ops.push(`0.6 w ${this.quarter(cx, cy, radius, from, sides[(index + 1) % 4]!)}`))
  }

  text(x: number, y: number, size: number, value: string, { bold = false, tone = 0 } = {}): void {
    this.ink(tone)
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${this.y(y)} Tm (${pdfString(value)}) Tj ET`)
  }

  wall(box: Box): void {
    this.fill(box, POCHE)
  }

  window(x: number, y: number, length: number, along: 'x' | 'y'): void {
    const depth = 14
    const box: Box = along === 'x' ? [x, y, length, depth] : [x, y, depth, length]
    this.fill(box, 1)
    this.frame(box, 0.7)
    if (along === 'x') this.line(x, y + depth / 2, x + length, y + depth / 2, 0.5)
    else this.line(x + depth / 2, y, x + depth / 2, y + length, 0.5)
  }

  door(x: number, y: number, width: number, hinge: 'left' | 'right', into: 'up' | 'down', depth: number): void {
    this.fill([x, y - 0.5, width, depth + 1], 1)
    const side = into === 'up' ? -1 : 1
    const base = into === 'up' ? y : y + depth
    const pivot = hinge === 'left' ? x : x + width
    this.line(pivot, base, pivot, base + side * width, 1.2)
    this.ink(0.35)
    this.ops.push(`0.5 w ${this.quarter(pivot, base, width, [0, side], [hinge === 'left' ? 1 : -1, 0])}`)
  }

  sideDoor(x: number, y: number, width: number, into: 'left' | 'right', depth: number): void {
    this.fill([x - 0.5, y, depth + 1, width], 1)
    const side = into === 'left' ? -1 : 1
    const base = into === 'left' ? x : x + depth
    this.line(base, y, base + side * width, y, 1.2)
    this.ink(0.35)
    this.ops.push(`0.5 w ${this.quarter(base, y, width, [side, 0], [0, 1])}`)
  }

  content(): string {
    return `${this.ops.join('\n')}\n`
  }
}

const OUTER: Box = [110, 100, 960, 560]
const WALL = 14
const CORRIDOR = { top: 344, bottom: 402 }

function bed(sheet: Sheet, x: number, y: number): void {
  sheet.frame([x, y, 62, 70], 0.6, FURNITURE)
  sheet.frame([x + 5, y + 4, 23, 14], 0.5, FURNITURE)
  sheet.frame([x + 34, y + 4, 23, 14], 0.5, FURNITURE)
  sheet.line(x, y + 26, x + 62, y + 26, 0.5, FURNITURE)
}

function table(sheet: Sheet, x: number, y: number): void {
  sheet.frame([x, y, 62, 32], 0.6, FURNITURE)
  for (const at of [12, 40]) {
    sheet.frame([x + at, y - 11, 13, 9], 0.5, FURNITURE)
    sheet.frame([x + at, y + 34, 13, 9], 0.5, FURNITURE)
  }
}

function sofa(sheet: Sheet, x: number, y: number): void {
  sheet.frame([x, y, 78, 28], 0.6, FURNITURE)
  sheet.frame([x + 6, y + 8, 66, 20], 0.5, FURNITURE)
  sheet.line(x + 39, y + 8, x + 39, y + 28, 0.5, FURNITURE)
}

function kitchen(sheet: Sheet, x: number, y: number, length: number): void {
  sheet.frame([x, y, length, 22], 0.6, FURNITURE)
  for (const [cx, cy] of [[10, 7], [22, 7], [10, 16], [22, 16]] as const) sheet.circle(x + cx, y + cy, 3.2)
  sheet.frame([x + length - 34, y + 4, 24, 14], 0.5, FURNITURE)
}

function bath(sheet: Sheet, x: number, y: number, tub: 'tub' | 'shower'): void {
  sheet.circle(x + 18, y + 66, 8)
  sheet.frame([x + 9, y + 74, 18, 8], 0.5, FURNITURE)
  sheet.frame([x + 40, y + 70, 22, 14], 0.5, FURNITURE)
  if (tub === 'tub') {
    sheet.frame([x + 6, y + 6, 66, 28], 0.8, 0.3)
    sheet.frame([x + 11, y + 10, 56, 20], 0.5, 0.45)
  } else {
    sheet.frame([x + 32, y + 6, 40, 40], 0.8, 0.3)
    sheet.line(x + 32, y + 6, x + 72, y + 46, 0.4, 0.45)
    sheet.line(x + 72, y + 6, x + 32, y + 46, 0.4, 0.45)
  }
}

function room(sheet: Sheet, x: number, y: number, name: string, area: string): void {
  sheet.text(x, y, 9, name, { bold: true })
  sheet.text(x, y + 11, 7.5, area, { tone: 0.35 })
}

function drawing(issue: PlanIssue): string {
  const sheet = new Sheet()
  const later = issue === 'D'
  const [left, top, width, height] = OUTER
  const right = left + width
  const bottom = top + height
  sheet.frame([28, 28, PLAN_WIDTH - 56, PLAN_HEIGHT - 56], 0.9)

  const axes = [left + 7, 330, 540, 662, 860, right - 7]
  axes.forEach((x, index) => {
    sheet.line(x, 62, x, bottom + 34, 0.25, 0.6)
    sheet.circle(x, 52, 9, 0.4)
    sheet.text(x - 2.5, 55, 8, String(index + 1), { tone: 0.3 })
  })

  sheet.wall([left, top, width, WALL])
  sheet.wall([left, bottom - WALL, width, WALL])
  sheet.wall([left, top, WALL, height])
  sheet.wall([right - WALL, top, WALL, height])
  sheet.wall([left, CORRIDOR.top, width, 8])
  sheet.wall([left, CORRIDOR.bottom, width, 8])
  sheet.wall([536, top, 10, CORRIDOR.top - top])
  sheet.wall([656, top, 10, CORRIDOR.top - top])
  sheet.wall([596, CORRIDOR.bottom, 10, bottom - CORRIDOR.bottom])

  const partition = later ? 372 : 330
  sheet.wall([290, top, 6, CORRIDOR.top - top])
  sheet.wall([448, 236, 6, CORRIDOR.top - 236])
  sheet.wall([448, 236, 88, 6])
  sheet.wall([860, top, 6, CORRIDOR.top - top])
  sheet.wall([partition, CORRIDOR.bottom, 6, bottom - CORRIDOR.bottom])
  sheet.wall([508, CORRIDOR.bottom, 6, 104])
  sheet.wall([508, 500, 88, 6])
  sheet.wall([850, CORRIDOR.bottom, 6, bottom - CORRIDOR.bottom])

  for (const x of [160, 340, 440, 720, 780, 920]) sheet.window(x, top, x === 720 ? 50 : 70, 'x')
  for (const x of [170, 430, 660, 920, ...(later ? [752] : [])]) sheet.window(x, bottom - WALL, 74, 'x')
  sheet.window(left, 170, 70, 'y')
  sheet.window(right - WALL, 480, 80, 'y')

  sheet.door(390, CORRIDOR.top, 40, 'left', 'up', 8)
  sheet.door(720, CORRIDOR.top, 40, later ? 'right' : 'left', 'up', 8)
  sheet.door(440, CORRIDOR.bottom, 40, 'left', 'down', 8)
  sheet.door(640, CORRIDOR.bottom, 40, 'left', 'down', 8)
  sheet.door(580, CORRIDOR.top, 44, 'left', 'up', 8)
  sheet.sideDoor(290, 268, 36, 'left', 6)
  sheet.sideDoor(448, 290, 32, 'right', 6)
  sheet.sideDoor(860, 270, 36, 'right', 6)
  sheet.sideDoor(partition, 440, 36, 'left', 6)
  sheet.sideDoor(508, 432, 32, 'right', 6)
  sheet.sideDoor(850, 440, 36, 'right', 6)

  for (let step = 0; step < 13; step += 1) {
    sheet.line(552, 122 + step * 11, 598, 122 + step * 11, 0.5, 0.35)
    sheet.line(604, 122 + step * 11, 650, 122 + step * 11, 0.5, 0.35)
  }
  sheet.line(601, 122, 601, 254, 1, 0.3)
  sheet.line(575, 250, 575, 130, 0.6, 0.3)
  sheet.line(575, 130, 627, 130, 0.6, 0.3)
  sheet.line(627, 130, 627, 246, 0.6, 0.3)

  bed(sheet, 150, 126)
  sofa(sheet, 318, 210)
  table(sheet, 458, 158)
  kitchen(sheet, 302, 118, 34)
  bath(sheet, 456, 244, later ? 'shower' : 'tub')
  bed(sheet, 940, 126)
  sofa(sheet, 690, 216)
  table(sheet, 780, 168)
  bed(sheet, 170, 540)
  table(sheet, 450, 560)
  sofa(sheet, 408, 604)
  bath(sheet, 516, 408, 'shower')
  table(sheet, 640, 560)
  sofa(sheet, 740, 470)
  bed(sheet, 940, 548)

  room(sheet, 150, 236, 'Zimmer', '14,20 m²')
  room(sheet, 352, 276, 'Wohnküche', '31,60 m²')
  room(sheet, 890, 236, 'Zimmer', '16,05 m²')
  room(sheet, 760, 284, 'Wohnküche', '34,10 m²')
  room(sheet, 170, 486, 'Zimmer', later ? '21,45 m²' : '18,10 m²')
  room(sheet, 400, 530, 'Wohnküche', later ? '22,30 m²' : '25,65 m²')
  room(sheet, 640, 500, 'Wohnküche', '36,80 m²')
  room(sheet, 890, 500, 'Zimmer', '18,90 m²')
  room(sheet, 820, 372, 'Gang', '34,20 m²')
  room(sheet, 588, 290, 'Stiege', 'REI 90')
  for (const [x, y, name] of [[124, 368, ''], [226, 370, 'Top 11'], [480, 370, 'Top 13'], [676, 370, 'Top 12'], [980, 370, 'Top 14']] as const)
    if (name) sheet.text(x, y, 8, name, { bold: true, tone: 0.45 })

  sheet.line(left, bottom + 24, right, bottom + 24, 0.4, 0.3)
  axes.slice(1).forEach((x, index) => {
    const before = axes[index]!
    sheet.line(before - 3, bottom + 27, before + 3, bottom + 21, 0.7, 0.2)
    sheet.line(x - 3, bottom + 27, x + 3, bottom + 21, 0.7, 0.2)
    sheet.text((before + x) / 2 - 9, bottom + 20, 7.5, `${((x - before) / 36).toFixed(2).replace('.', ',')}`, { tone: 0.25 })
  })

  sheet.frame([790, 728, 372, 86], 0.9)
  sheet.line(790, 758, 1162, 758, 0.4)
  sheet.line(1086, 728, 1086, 814, 0.4)
  sheet.text(802, 748, 11, 'Wohnbau Seestadt C4', { bold: true })
  sheet.text(802, 776, 9, 'Grundriss 2. Obergeschoss  ·  M 1:100')
  sheet.text(802, 794, 8, 'Ausführungsplanung  ·  Architekturbüro Nord', { tone: 0.35 })
  sheet.text(1098, 748, 8, 'Index', { tone: 0.35 })
  sheet.text(1110, 796, 26, issue, { bold: true })
  return sheet.content()
}

export function comparedPlanPdf(issue: PlanIssue): Uint8Array<ArrayBuffer> {
  const content = drawing(issue)
  return assemblePdf([
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PLAN_WIDTH} ${PLAN_HEIGHT}]/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>/Contents 4 0 R>>`,
    `<</Length ${content.length}>>\nstream\n${content}endstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>',
  ])
}

export const OLDER_PLAN = { id: '0b6f1d52-6a1e-4c55-9a35-1f2f6f0c0c01', filename: 'Grundriss_2OG_Index-C.pdf' }
export const NEWER_PLAN = { id: '0b6f1d52-6a1e-4c55-9a35-1f2f6f0c0d02', filename: 'Grundriss_2OG_Index-D.pdf' }

const shares = ([x, y, w, h]: Box): [number, number, number, number] => [x / PLAN_WIDTH, y / PLAN_HEIGHT, w / PLAN_WIDTH, h / PLAN_HEIGHT]

export const COMPARED_PLAN_CARD: Extract<AnswerCard, { type: 'revision_compare' }> = {
  type: 'revision_compare',
  older_id: OLDER_PLAN.id,
  newer_id: NEWER_PLAN.id,
  older_name: OLDER_PLAN.filename,
  newer_name: NEWER_PLAN.filename,
  page: 1,
  alignment: null,
  changes: [
    { region: shares([326, 408, 56, 242]), label: 'Trennwand in Top 13 verschoben', triage: null },
    { region: shares([714, 300, 52, 54]), label: 'Tür zu Top 12 schlägt anders auf', triage: null },
    { region: shares([748, 642, 82, 20]), label: 'Fenster in Top 14 ergänzt', triage: null },
    { region: shares([458, 246, 74, 48]), label: 'Bad in Top 11: Dusche statt Wanne', triage: null },
    { region: shares([1086, 760, 76, 54]), label: 'Index im Plankopf', triage: { kind: 'sheet', matters: 0.2, sure: 0.9 } },
  ],
  summary: ['Vier Änderungen am Grundriss, eine im Plankopf.'],
}
