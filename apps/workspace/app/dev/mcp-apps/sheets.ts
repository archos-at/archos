const INK = '#1c1b1a'
const line = (d: string, width = 1.5, extra = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width}" ${extra}/>`
const block = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${INK}"/>`
const gap = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>`
const word = (x: number, y: number, text: string, size = 15, weight = 400, anchor = 'start') =>
  `<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${INK}">${text}</text>`
const room = (x: number, y: number, name: string, area: string) => word(x, y, name, 17, 600) + word(x, y + 21, area, 14)
const box = (x: number, y: number, w: number, h: number, r = 3) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${INK}" stroke-width="1.2"/>`

const windowAcross = (x: number, y: number, w: number) => gap(x, y, w, 22) + line(`M${x} ${y}h${w}M${x} ${y + 22}h${w}M${x} ${y + 11}h${w}M${x} ${y}v22M${x + w} ${y}v22`, 1.2)
const windowDown = (x: number, y: number, h: number) => gap(x, y, 22, h) + line(`M${x} ${y}v${h}M${x + 22} ${y}v${h}M${x + 11} ${y}v${h}M${x} ${y}h22M${x} ${y + h}h22`, 1.2)
const doorAcross = (x: number, y: number, w: number, depth: number) => gap(x, y, w, depth) + line(`M${x} ${y + depth}v${w}`, 2.5) + line(`M${x} ${y + depth + w}A${w} ${w} 0 0 0 ${x + w} ${y + depth}`, 1)
const doorDown = (x: number, y: number, w: number, depth: number) => gap(x, y, depth, w) + line(`M${x} ${y}h${-w}`, 2.5) + line(`M${x - w} ${y}A${w} ${w} 0 0 0 ${x} ${y + w}`, 1)

function chainAcross(y: number, stops: readonly number[]): string {
  const ticks = stops.map((x) => line(`M${x} ${y - 9}v18M${x - 6} ${y + 6}l12 -12`, 1.2)).join('')
  const figures = stops.slice(1).map((x, index) => word((x + stops[index]) / 2, y - 6, ((x - stops[index]) / 62).toFixed(2).replace('.', ','), 12, 400, 'middle')).join('')
  return line(`M${stops[0]} ${y}H${stops[stops.length - 1]}`, 1) + ticks + figures
}

const SHELL =
  block(120, 130, 900, 22) + block(120, 770, 900, 22) + block(120, 130, 22, 662) + block(998, 130, 22, 662) +
  block(560, 152, 14, 618) + block(574, 450, 424, 14) +
  windowDown(120, 250, 190) + windowDown(120, 540, 130) + windowAcross(640, 130, 120) + windowAcross(700, 770, 190) + windowDown(998, 540, 130) +
  doorDown(560, 660, 80, 14)

const FURNITURE =
  box(170, 200, 90, 210, 8) + box(170, 200, 28, 210, 8) + box(320, 260, 110, 80, 4) + box(330, 560, 150, 84, 4) +
  [350, 400, 450].map((x) => box(x - 13, 530, 26, 24, 5) + box(x - 13, 650, 26, 24, 5)).join('') +
  box(770, 560, 150, 180, 4) + box(780, 690, 60, 42, 6) + box(850, 690, 60, 42, 6) + box(720, 700, 38, 38) + box(932, 700, 38, 38) + box(590, 480, 34, 170) +
  box(588, 156, 190, 40) + box(604, 162, 40, 28) + [690, 712, 734, 756].map((x) => `<circle cx="${x}" cy="176" r="8" fill="none" stroke="${INK}" stroke-width="1.2"/>`).join('')

const titleBlock = (index: string, date: string) =>
  box(1076, 760, 300, 200, 0) + line('M1076 812h300M1076 864h300M1076 916h220M1296 864v96', 1.2) +
  word(1092, 793, 'Wohnhaus Lindengasse', 18, 600) + word(1092, 844, 'Grundriss 1. Obergeschoss', 15) +
  word(1092, 896, 'Einreichung · M 1:100', 14) + word(1092, 944, date, 14) + word(1336, 928, index, 44, 600, 'middle')

const north = `<g transform="translate(1326 130)"><circle r="30" fill="none" stroke="${INK}" stroke-width="1.5"/><path d="M0 -30L11 14L0 6L-11 14Z" fill="${INK}"/></g>`

const paper = (drawing: string, moved = 0) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1414" height="1000" viewBox="0 0 1414 1000"><rect width="1414" height="1000" fill="#fff"/><g transform="translate(${moved} 0)">${drawing}</g></svg>`

const ALWAYS = SHELL + FURNITURE + north + room(330, 440, 'Wohnen', '38,4 m²') + room(640, 610, 'Schlafen', '19,8 m²')

export const olderSheet = (): string =>
  paper(ALWAYS + windowAcross(260, 770, 130) + doorAcross(860, 450, 80, 14) + room(700, 300, 'Küche', '17,9 m²') + chainAcross(850, [120, 260, 390, 560, 700, 890, 1020]) + titleBlock('B', '03.11.2026'))

/** Drawn 21 units to the right of the older one, as a second plot of the same plan is. */
export const newerSheet = (): string =>
  paper(
    ALWAYS + block(800, 152, 14, 298) + windowAcross(230, 770, 200) + doorAcross(690, 450, 80, 14) + doorAcross(880, 450, 80, 14) + room(610, 300, 'Küche', '9,6 m²') + room(860, 420, 'Bad', '8,1 m²') +
      box(900, 160, 90, 180, 10) + box(908, 168, 74, 164, 18) + box(826, 160, 52, 40, 8) + chainAcross(850, [120, 230, 430, 560, 700, 890, 1020]) + titleBlock('C', '01.12.2026'),
    21,
  )

const paragraph = (y: number, widths: readonly number[]) => widths.map((width, index) => `<rect x="96" y="${y + index * 20}" width="${width}" height="6" fill="#b9b6b1"/>`).join('')

const CLAUSE = ['Haupttreppen dienen als Fluchtweg für alle Geschoße.', 'Die nutzbare Laufbreite beträgt mindestens 1,20 m, gemessen', 'zwischen den Handläufen. Einengungen durch Türen sind', 'nicht zulässig.']

export const letterSheet = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="707" height="1000" viewBox="0 0 707 1000"><rect width="707" height="1000" fill="#fff"/>${word(96, 130, 'Brandschutzkonzept', 30, 600)}${word(96, 164, 'Wohnhaus Lindengasse, Haus B', 17)}${paragraph(220, [515, 500, 515, 480, 300])}${word(96, 380, '3.2 Fluchtwege', 20, 600)}${CLAUSE.map((text, index) => word(96, 418 + index * 24, text, 16)).join('')}${box(96, 560, 515, 210, 0)}${line('M96 602h515M96 644h515M96 686h515M96 728h515M330 560v210', 1)}${paragraph(810, [515, 500, 340])}</svg>`
