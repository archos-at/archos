import type { FilesPageWord, FilesPageWords } from '@/lib/files-contract/types.generated'
import { MAX_PAGE_REGIONS, type PageRegion } from '@/shared/page-region'

const OMISSION = /\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)|…|\.{3}/
const SHORTEST_PIECE = 4
/** A glyph's mean advance and a line's height as shares of its type size: the reader gives each run's centre, not its box. */
const ADVANCE = 0.52
const LINE = 1.25

const isDigit = (ch: string | undefined): boolean => ch !== undefined && /\p{N}/u.test(ch)

/** Spaces, hyphens and quotation marks go; a separator between digits and a comparison sign stay, so 1,20 is not 120 and "≤ 40 m" is not "40 m". */
export function comparable(text: string): Array<{ ch: string; at: number }> {
  const out: Array<{ ch: string; at: number }> = []
  const source = [...text]
  source.forEach((raw, at) => {
    const near = (step: 1 | -1) => isDigit(source[at + step])
    for (const ch of raw.normalize('NFKC').toLowerCase()) {
      const separator = (ch === ',' || ch === '.') && near(-1) && near(1)
      if (separator || /[\p{L}\p{N}<>=≤≥%°§±]/u.test(ch)) out.push({ ch, at })
    }
  })
  return out
}

const joined = (text: string): string =>
  comparable(text)
    .map(({ ch }) => ch)
    .join('')

export function piecesOf(quote: string): string[] {
  return quote
    .split(OMISSION)
    .map(joined)
    .filter((piece) => piece.length >= SHORTEST_PIECE)
}

function placesOf(haystack: string, pieces: readonly string[]): Array<{ from: number; to: number }> | null {
  let from = 0
  const places: Array<{ from: number; to: number }> = []
  for (const piece of pieces) {
    const at = haystack.indexOf(piece, from)
    if (at < 0) return null
    places.push({ from: at, to: at + piece.length })
    from = at + piece.length
  }
  return places.length > 0 ? places : null
}

export const standsIn = (text: string, quote: string): boolean => placesOf(joined(text), piecesOf(quote)) !== null

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

function boxOf(run: FilesPageWord, from: number, to: number, page: FilesPageWords): PageRegion['box'] {
  const length = [...run.text].length
  const whole = length * run.size * ADVANCE
  const along = [-whole / 2 + (whole * from) / length, -whole / 2 + (whole * to) / length] as const
  const across = (run.size * LINE) / 2
  const upright = run.turn % 180 === 0
  const [first, last] = run.turn === 180 || run.turn === 270 ? [-along[1], -along[0]] : along
  const [x0, x1, y0, y1] = upright
    ? [run.x + first, run.x + last, run.y - across, run.y + across]
    : [run.x - across, run.x + across, run.y + first, run.y + last]
  return [clamp(x0 / page.width), clamp(y0 / page.height), clamp(x1 / page.width), clamp(y1 / page.height)]
}

const asRead = (runs: readonly FilesPageWord[]): FilesPageWord[] =>
  [...runs].sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.size, b.size) / 2 ? a.y - b.y : a.x - b.x))

function markedIn(runs: readonly FilesPageWord[], pieces: readonly string[], page: FilesPageWords): PageRegion[] | null {
  const chars = runs.flatMap((run, index) => comparable(run.text).map(({ ch, at }) => ({ ch, at, index })))
  const places = placesOf(chars.map(({ ch }) => ch).join(''), pieces)
  if (!places) return null
  const marked = new Map<number, { from: number; to: number }>()
  for (const { from, to } of places) {
    for (const { index, at } of chars.slice(from, to)) {
      const held = marked.get(index)
      marked.set(index, held ? { from: Math.min(held.from, at), to: Math.max(held.to, at + 1) } : { from: at, to: at + 1 })
    }
  }
  return [...marked].map(([index, { from, to }]) => ({ box: boxOf(runs[index] as FilesPageWord, from, to, page) }))
}

function perLine(regions: readonly PageRegion[]): PageRegion[] {
  const lines: PageRegion[] = []
  for (const { box } of regions) {
    const last = lines.at(-1)
    const sameLine = last !== undefined && Math.abs((last.box[1] + last.box[3]) / 2 - (box[1] + box[3]) / 2) < (box[3] - box[1]) / 2
    if (last && (sameLine || lines.length === MAX_PAGE_REGIONS)) {
      last.box = [Math.min(last.box[0], box[0]), Math.min(last.box[1], box[1]), Math.max(last.box[2], box[2]), Math.max(last.box[3], box[3])]
    } else lines.push({ box: [...box] })
  }
  return lines
}

export function regionsOfQuote(page: FilesPageWords, quote: string): PageRegion[] | null {
  const pieces = piecesOf(quote)
  if (pieces.length === 0 || page.width <= 0 || page.height <= 0) return null
  const found = markedIn(page.words, pieces, page) ?? markedIn(asRead(page.words), pieces, page)
  return found ? perLine(found) : null
}
