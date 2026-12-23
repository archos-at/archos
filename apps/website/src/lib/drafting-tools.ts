export interface Drawing {
  width: number
  height: number
  marks: string
}

const path = (look: string, d: string): string => `<path class="tool-${look}" d="${d}"/>`
const box = (look: string, x: number, y: number, width: number, height: number, round = 0): string =>
  `<rect class="tool-${look}" x="${x}" y="${y}" width="${width}" height="${height}" rx="${round}"/>`
const disc = (look: string, x: number, y: number, r: number): string => `<circle class="tool-${look}" cx="${x}" cy="${y}" r="${r}"/>`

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

const envelope: Drawing = {
  width: 200,
  height: 130,
  marks: box('paper', 1, 1, 198, 128, 2) + path('line', 'M2 128L78 62M198 128L122 62M2 2L92 74Q100 80 108 74L198 2'),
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

export const DRAFTING_TOOLS = { plans, notebook, loupe, envelope, stamp, pencil } as const satisfies Record<string, Drawing>

export type DraftingTool = keyof typeof DRAFTING_TOOLS
