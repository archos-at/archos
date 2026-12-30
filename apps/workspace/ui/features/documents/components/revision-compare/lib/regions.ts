import type { CompareFacts, CompareMove, CompareOpening, NumberedRegion } from '@/lib/documents/revision-compare-types'
import type { CompareAlignment, CompareRegion, PageSize } from '../types'

export { numberRegions, type NumberedRegion } from '@/lib/documents/revision-compare-types'

export interface PixelBox {
  left: number
  top: number
  width: number
  height: number
}

const unit = (value: number): number => (Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0)

export function regionToPixels(
  region: Pick<CompareRegion, 'x' | 'y' | 'w' | 'h'>,
  size: PageSize,
): PixelBox {
  const x = unit(region.x)
  const y = unit(region.y)
  const w = Math.min(unit(region.w), 1 - x)
  const h = Math.min(unit(region.h), 1 - y)
  return {
    left: x * size.width,
    top: y * size.height,
    width: w * size.width,
    height: h * size.height,
  }
}

export function regionsOnPage(regions: readonly NumberedRegion[], page: number): NumberedRegion[] {
  return regions.filter((entry) => entry.region.page === page)
}

export interface PageAnswer {
  regions: readonly CompareRegion[]
  summary: readonly string[]
  alignment?: CompareAlignment | null
  facts?: CompareFacts | null
  openings?: readonly CompareOpening[]
  moves?: readonly CompareMove[]
}

export function mergeAnswers(answers: ReadonlyMap<number, PageAnswer>): CompareRegion[] {
  return [...answers].flatMap(([page, answer]) => answer.regions.map((region) => ({ ...region, page })))
}

export interface ChangeRow extends NumberedRegion {
  sentence?: string
}

export interface ChangeGroup {
  page: number
  rows: ChangeRow[]
  notes: string[]
}

const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export function groupByPage(
  regions: readonly NumberedRegion[],
  sentences: ReadonlyMap<number, readonly string[]> = new Map(),
  pageFacts: ReadonlyMap<number, readonly string[]> = new Map(),
): ChangeGroup[] {
  const pages = new Set<number>([...regions.map((entry) => entry.region.page), ...sentences.keys(), ...pageFacts.keys()])
  return [...pages]
    .sort((a, b) => a - b)
    .map((page) => {
      const onPage = regionsOnPage(regions, page).sort((a, b) => a.number - b.number)
      const lines = [...(sentences.get(page) ?? [])]
      const repeats = (line: string): boolean => onPage.some((entry) => sameText(entry.region.label, line))
      if (onPage.length > 0 && lines.length === onPage.length) {
        const answered = [...onPage].sort((a, b) => a.index - b.index)
        const sentenceOf = new Map(answered.map((entry, index) => [entry.number, lines[index] ?? '']))
        return {
          page,
          rows: onPage.map((entry) => {
            const line = sentenceOf.get(entry.number) ?? ''
            return sameText(line, entry.region.label) ? { ...entry } : { ...entry, sentence: line }
          }),
          notes: [...(pageFacts.get(page) ?? [])],
        }
      }
      return { page, rows: onPage.map((entry) => ({ ...entry })), notes: [...(pageFacts.get(page) ?? []), ...lines.filter((line) => !repeats(line))] }
    })
}

export function centeredScroll(
  frame: PixelBox & { scrollLeft: number; scrollTop: number; scrollWidth: number; scrollHeight: number },
  box: PixelBox,
): { left: number; top: number } {
  const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), Math.max(max, 0))
  const left = frame.scrollLeft + (box.left - frame.left) - (frame.width - box.width) / 2
  const top = frame.scrollTop + (box.top - frame.top) - (frame.height - box.height) / 2
  return {
    left: clamp(left, frame.scrollWidth - frame.width),
    top: clamp(top, frame.scrollHeight - frame.height),
  }
}

/** The change a step leads to: from the one in hand, else the first on this page or after it (the last on it or before, going back); past either end it goes round. */
export function changeBeside(
  numbered: readonly NumberedRegion[],
  from: { pinned: number | null; page: number },
  delta: 1 | -1,
): number | null {
  if (numbered.length === 0) return null
  const at = from.pinned === null ? -1 : numbered.findIndex(({ number }) => number === from.pinned)
  if (at !== -1) return numbered[(at + delta + numbered.length) % numbered.length]?.number ?? null
  const near =
    delta > 0 ? numbered.find(({ region }) => region.page >= from.page) : numbered.findLast(({ region }) => region.page <= from.page)
  return (near ?? numbered.at(delta > 0 ? 0 : -1))?.number ?? null
}
