export interface Drawing {
  width: number
  height: number
  marks: string
}

const path = (look: string, d: string): string => `<path class="tool-${look}" d="${d}"/>`
const box = (look: string, x: number, y: number, width: number, height: number, round = 0): string =>
  `<rect class="tool-${look}" x="${x}" y="${y}" width="${width}" height="${height}" rx="${round}"/>`
const disc = (look: string, x: number, y: number, r: number): string => `<circle class="tool-${look}" cx="${x}" cy="${y}" r="${r}"/>`
const every = (step: number, from: number, to: number, mark: (at: number, n: number) => string): string =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, n) => mark(from + n * step, n)).join('')
const tickLength = (n: number): number => (n % 10 === 0 ? 15 : n % 5 === 0 ? 10 : 6)

const plans: Drawing = {
  width: 440,
  height: 330,
  marks: [
    box('paper', 26, 1, 413, 302),
    box('paper', 1, 27, 413, 302),
    path('wall', 'M80 66H50V120M50 180V280H250M284 280H330V250M330 200V66H300M230 66H150M190 66V200M190 230V280'),
    path('line', 'M80 63H150M80 69H150M230 63H300M230 69H300M47 120V180M53 120V180M327 200V250M333 200V250'),
    path('line', 'M190 200H160A30 30 0 0 0 190 230M284 280V246A34 34 0 0 0 250 280'),
    path('former', 'M194 146H214M244 146H326M214 146V116A30 30 0 0 1 244 146'),
    path('change', 'M194 178H214M244 178H326'),
    path('changeline', 'M214 178V148A30 30 0 0 1 244 178'),
    path('line', 'M50 304H330M50 298V310M190 298V310M330 298V310'),
    path('line', 'M358 230H400M358 246H400M358 262H384M358 278H392'),
  ].join(''),
}

const notebook: Drawing = {
  width: 200,
  height: 290,
  marks: box('ink', 0, 0, 200, 290, 7) + path('cut', 'M14 0V290') + box('gap', 168, 0, 7, 290),
}

const model: Drawing = {
  width: 220,
  height: 220,
  marks: [
    box('paper', 1, 1, 218, 218),
    path('fine', 'M1 62C60 40 96 70 140 44S196 18 219 24M1 104C52 84 92 112 142 84S200 54 219 62M1 150C60 128 104 156 150 126S204 94 219 102M1 196C62 172 110 200 158 168S206 134 219 142M60 219C104 212 136 224 172 204S208 176 219 180'),
    path('ink', 'M36 118L54 136H108V82L90 64V118ZM122 160L136 174H200V126L186 112V160Z'),
    box('paper', 36, 64, 54, 54),
    box('paper', 122, 112, 64, 48),
    path('line', 'M122 136H186'),
    path('ink', 'M132 76L141 85H177V49L168 40V76Z'),
    box('paper', 132, 40, 36, 36),
  ].join(''),
}

const square: Drawing = {
  width: 220,
  height: 220,
  marks: [
    `<path class="tool-paper" fill-rule="evenodd" d="M1 3V219H217ZM44 108V176H112Z"/>`,
    every(6, 12, 186, (x, n) => path('line', `M${x} 219V${219 - tickLength(n)}`)),
    every(6, 34, 208, (y, n) => path('line', `M1 ${y}H${1 + tickLength(n)}`)),
  ].join(''),
}

const loupe: Drawing = {
  width: 124,
  height: 340,
  marks: [
    disc('glass', 62, 62, 56),
    disc('ring', 62, 62, 57),
    path('line', 'M27 50A38 38 0 0 1 50 27'),
    box('paper', 54, 122, 16, 22),
    box('ink', 50, 140, 24, 200, 12),
  ].join(''),
}

const compass: Drawing = {
  width: 64,
  height: 340,
  marks: [
    box('ink', 26, 0, 12, 34, 3),
    path('paper', 'M26 58L10 292L18 296L32 72Z'),
    path('paper', 'M38 58L54 212L45 214L32 72Z'),
    path('paper', 'M44 214H56L55 290H47Z'),
    path('line', 'M13 294L11 339M4 150H60'),
    path('ink', 'M47 290H55L51 339Z'),
    box('ink', 25, 141, 14, 18, 3),
    disc('paper', 32, 52, 17),
    disc('ink', 32, 52, 5),
  ].join(''),
}

const envelope: Drawing = {
  width: 200,
  height: 130,
  marks: box('paper', 1, 1, 198, 128, 2) + path('line', 'M2 128L78 62M198 128L122 62M2 2L92 74Q100 80 108 74L198 2'),
}

const CLIP = 'M8 34V88a10 10 0 0 0 20 0V16a14 14 0 0 0-28 0V94a18 18 0 0 0 36 0V30'
const clips: Drawing = {
  width: 192,
  height: 130,
  marks: [3, 77, 151].map((x) => `<g transform="translate(${x} 9)">${path('wire', CLIP)}</g>`).join(''),
}

const stamp: Drawing = {
  width: 200,
  height: 110,
  marks: [
    path('ink', 'M0 55C0 32 22 20 52 20C88 20 100 42 128 42H158V68H128C100 68 88 90 52 90C22 90 0 78 0 55Z'),
    box('paper', 157, 3, 30, 104, 3),
    box('ink', 187, 7, 9, 96),
  ].join(''),
}

const roll: Drawing = {
  width: 212,
  height: 56,
  marks: [
    path('paper', 'M12 1H198C206 1 211 13 211 28S206 55 198 55H12C5 55 1 43 1 28S5 1 12 1Z'),
    path('line', 'M198 55C190 55 185 43 185 28S190 1 198 1M198 44C193 44 191 36 191 28S194 13 199 13S205 20 205 28S202 36 199 36S196 32 196 28'),
    box('ink', 84, 0, 10, 56, 2),
  ].join(''),
}

const ruler: Drawing = {
  width: 688,
  height: 48,
  marks: [
    box('paper', 1, 1, 686, 46, 2),
    path('line', 'M1 24H687'),
    every(5.5, 14, 674, (x, n) => path('line', `M${x} 1V${1 + tickLength(n)}`)),
    every(11, 14, 674, (x, n) => path('line', `M${x} 47V${47 - tickLength(n)}`)),
  ].join(''),
}

const pencil: Drawing = {
  width: 480,
  height: 22,
  marks: [
    path('paper', 'M62 1L4 11L62 21Z'),
    path('red', 'M20 8.2L0 11L20 13.8Z'),
    path('red', 'M62 0H436V22H62C56 18 56 15 62 14.7C56 12 56 10 62 7.3C56 7 56 4 62 0Z'),
    path('cut', 'M62 7.3H436M62 14.7H436'),
    path('ink', 'M436 0H474Q480 0 480 6V16Q480 22 474 22H436Z'),
  ].join(''),
}

export const DRAFTING_TOOLS = { plans, notebook, model, loupe, compass, envelope, clips, stamp, square, roll, ruler, pencil } as const satisfies Record<string, Drawing>

export type DraftingTool = keyof typeof DRAFTING_TOOLS
