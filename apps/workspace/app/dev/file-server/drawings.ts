import { assemblePdf, pdfString } from '../_fixtures/sample-pdf'

const WIDTH = 1190
const HEIGHT = 842
const PAPER = 1

type Point = readonly [x: number, y: number]
type Mark =
  | { kind: 'fill'; at: readonly Point[]; tone: number }
  | { kind: 'line'; at: readonly Point[]; tone: number; width: number }
  | { kind: 'words'; x: number; y: number; size: number; said: string; tone: number }

const fill = (tone: number, ...at: Point[]): Mark => ({ kind: 'fill', at, tone })
const box = (x: number, y: number, w: number, h: number, tone = 0.2): Mark => fill(tone, [x, y], [x + w, y], [x + w, y + h], [x, y + h])
const line = (width: number, tone: number, ...at: Point[]): Mark => ({ kind: 'line', at, tone, width })
const words = (x: number, y: number, size: number, said: string, tone = 0): Mark => ({ kind: 'words', x, y, size, said, tone })
const steps = (count: number, one: (at: number) => Mark): Mark[] => Array.from({ length: count }, (_, at) => one(at))
const glazing = (x: number, y: number, w: number, h: number): Mark[] => [
  box(x, y, w, h, PAPER),
  line(0.8, 0, [x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]),
  w > h ? line(0.5, 0, [x, y + h / 2], [x + w, y + h / 2]) : line(0.5, 0, [x + w / 2, y], [x + w / 2, y + h]),
]
const door = (x: number, y: number, size: number): Mark[] => [
  box(x, y - 1, size, 12, PAPER),
  line(1.2, 0, [x, y + 5], [x, y + 5 + size]),
  line(0.5, 0.4, ...Array.from({ length: 9 }, (_, at): Point => [x + size * Math.sin((at * Math.PI) / 16), y + 5 + size * Math.cos((at * Math.PI) / 16)])),
]
const room = (x: number, y: number, name: string, area: string): Mark[] => [words(x, y, 11, name), words(x, y + 14, 9, `${area} m²`, 0.4)]

const sheet = (title: string, index: string, date: string): Mark[] => [
  line(1, 0, [28, 28], [1162, 28], [1162, 814], [28, 814], [28, 28]),
  line(1, 0, [800, 814], [800, 712], [1162, 712]),
  line(0.5, 0.3, [800, 748], [1162, 748]),
  line(0.5, 0.3, [1080, 712], [1080, 814]),
  words(814, 735, 13, 'Wohnhaus Lindengasse'),
  words(814, 770, 10, `${title}  ·  M 1:100`),
  words(814, 788, 9, `Einreichung  ·  ${date}`, 0.4),
  words(814, 804, 9, 'Huber Architektur ZT GmbH', 0.4),
  words(1092, 733, 9, 'Index', 0.4),
  words(1106, 794, 34, index),
]

function storey(title: string, rooms: readonly (readonly [string, string])[]): Mark[] {
  const [living, kitchen, first, second, bath] = rooms
  return [
    ...sheet(title, 'C', '25.12.2026'),
    box(170, 110, 760, 16), box(170, 594, 760, 16), box(170, 110, 16, 500), box(914, 110, 16, 500),
    box(186, 350, 744, 9), box(540, 126, 9, 224), box(660, 126, 9, 224), box(430, 359, 9, 235), box(690, 359, 9, 235),
    ...[230, 380, 720, 820].flatMap((x) => glazing(x, 110, 70, 16)),
    ...[220, 320, 500, 600, 750, 840].flatMap((x) => glazing(x, 594, 64, 16)),
    ...glazing(170, 200, 16, 80), ...glazing(914, 440, 16, 80),
    ...door(480, 349, 42), ...door(610, 349, 42), ...door(720, 349, 42), ...door(240, 349, 42),
    ...steps(13, (at) => line(0.6, 0.35, [556, 150 + at * 13], [652, 150 + at * 13])),
    line(0.8, 0.2, [604, 320], [604, 150]),
    line(0.6, 0.45, [210, 150], [300, 150], [300, 185], [210, 185], [210, 150]),
    line(0.6, 0.45, [460, 530], [540, 530], [540, 580], [460, 580], [460, 530]),
    line(0.6, 0.45, [840, 390], [900, 390], [900, 420], [840, 420], [840, 390]),
    ...room(330, 240, ...living), ...room(480, 460, ...kitchen), ...room(250, 470, ...first), ...room(750, 240, ...second), ...room(760, 480, ...bath),
    line(0.5, 0.3, [170, 650], [930, 650]),
    ...[170, 434, 544, 664, 694, 930].map((x) => line(0.8, 0.2, [x - 4, 654], [x + 4, 646])),
    words(290, 644, 9, '7,30', 0.3), words(800, 644, 9, '6,55', 0.3), words(480, 644, 9, '3,05', 0.3),
  ]
}

function section(index: string, date: string, dormer: boolean): Mark[] {
  const floors = [620, 510, 400, 290]
  return [
    ...sheet('Schnitt A-A', index, date),
    fill(0.86, [60, 620], [1130, 620], [1130, 676], [60, 676]),
    line(2, 0, [60, 620], [300, 620]), line(2, 0, [800, 620], [1130, 620]),
    box(300, 290, 14, 386), box(786, 290, 14, 386), box(300, 664, 500, 14),
    ...floors.map((y) => box(300, y - 8, 500, 10)),
    box(600, 290, 8, 374),
    fill(0.2, [280, 292], [550, 150], [820, 292], [800, 292], [550, 164], [300, 292]),
    ...(dormer ? [box(640, 176, 90, 72, PAPER), line(3, 0.1, [640, 212], [640, 178], [736, 178], [736, 252]), ...glazing(726, 192, 10, 46)] : []),
    ...floors.slice(0, 3).flatMap((y) => [...glazing(300, y - 74, 14, 46), ...glazing(786, y - 74, 14, 46)]),
    ...floors.slice(0, 3).map((y) => line(1.6, 0.25, ...Array.from({ length: 23 }, (_, at): Point => [622 + Math.ceil(at / 2) * 12, y - 8 - Math.floor(at / 2) * 9.3]))),
    ...[['+13,40', 150], ['+9,30', 290], ['+6,20', 400], ['+3,10', 510], ['±0,00', 620]].flatMap(([level, y]) => [line(0.5, 0.4, [830, Number(y)], [900, Number(y)]), words(850, Number(y) - 4, 10, String(level), 0.25)]),
    ...[['Dachgeschoss', 262], ['2. Obergeschoss', 350], ['1. Obergeschoss', 460], ['Erdgeschoss', 570]].map(([name, y]) => words(380, Number(y), 11, String(name), 0.3)),
  ]
}

const EG = storey('Grundriss Erdgeschoss', [['Wohnen', '34,20'], ['Küche', '18,65'], ['Arbeiten', '16,40'], ['Zimmer', '15,80'], ['Bad', '9,25']])
const OG1 = storey('Grundriss 1. Obergeschoss', [['Zimmer', '28,10'], ['Vorraum', '14,30'], ['Zimmer', '17,90'], ['Zimmer', '15,80'], ['Bad', '9,25']])
const SECTION = section('D', '22.12.2026', false)
const SECTION_NOW = section('D', '28.12.2026', true)

/** What a file of the sample office shows: the copy in the project, or the state its server has now. */
export function drawingOf(name: string, now: boolean): readonly Mark[] | null {
  if (name.includes('Grundriss_EG')) return EG
  if (name.includes('Grundriss_OG1')) return OG1
  return name.includes('Schnitt') ? (now ? SECTION_NOW : SECTION) : null
}

export function asPdf(marks: readonly Mark[]): Uint8Array<ArrayBuffer> {
  const up = ([x, y]: Point): string => `${x.toFixed(1)} ${(HEIGHT - y).toFixed(1)}`
  const path = (at: readonly Point[]): string => `${up(at[0])} m ${at.slice(1).map((point) => `${up(point)} l`).join(' ')}`
  const content = marks
    .map((mark) => {
      if (mark.kind === 'fill') return `${mark.tone} g ${path(mark.at)} f`
      if (mark.kind === 'line') return `${mark.tone} G ${mark.width} w ${path(mark.at)} S`
      return `${mark.tone} g BT /F1 ${mark.size} Tf ${up([mark.x, mark.y])} Td (${pdfString(mark.said)}) Tj ET`
    })
    .join('\n')
  return assemblePdf([
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${WIDTH} ${HEIGHT}]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>`,
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
  ])
}

export function asPicture(marks: readonly Mark[]): string {
  const ink = (tone: number): string => `rgb(${Array(3).fill(Math.round(tone * 255)).join()})`
  const shapes = marks.map((mark) => {
    if (mark.kind === 'words') return `<text x="${mark.x}" y="${mark.y}" font-size="${mark.size}" font-family="Helvetica, Arial" fill="${ink(mark.tone)}">${mark.said}</text>`
    const points = `points="${mark.at.map((point) => point.join()).join(' ')}"`
    return mark.kind === 'fill' ? `<polygon ${points} fill="${ink(mark.tone)}"/>` : `<polyline ${points} fill="none" stroke="${ink(mark.tone)}" stroke-width="${mark.width}"/>`
  })
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="#fff"/>${shapes.join('')}</svg>`)}`
}
