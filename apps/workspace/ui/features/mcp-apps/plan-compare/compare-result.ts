import type { CallToolResult } from '@modelcontextprotocol/client'
import { byImportance, isMinor, parseRevisionVisualChanges, type CompareAlignment, type CompareRegion } from '@/lib/documents/revision-compare-types'

export interface ComparePair {
  newer: string
  older: string
  page: number
}

export interface ComparedPage {
  olderName: string
  newerName: string
  alignment: CompareAlignment | null
  changes: CompareRegion[]
  minor: CompareRegion[]
  summary: string[]
}

type Fields = Readonly<Record<string, unknown>>

const fieldsOf = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {})
const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

export function pairOfInput(input: Fields | null): ComparePair | null {
  const given = fieldsOf(input)
  const params = fieldsOf(given.params)
  const body = fieldsOf(given.body)
  const newer = textOf(params.id) ?? textOf(given.id)
  const older = textOf(body.older) ?? textOf(given.older)
  const page = Number(body.page ?? given.page ?? 1)
  return newer && older ? { newer, older, page: Number.isInteger(page) && page > 0 ? page : 1 } : null
}

export function comparedPageOf(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): ComparedPage | null {
  const raw = fieldsOf(result.structuredContent)
  const olderName = textOf(raw.older_name)
  const newerName = textOf(raw.newer_name)
  if (result.isError || !olderName || !newerName) return null
  const { regions, summary, alignment } = parseRevisionVisualChanges(raw)
  const ranked = byImportance(regions)
  const changes = ranked.filter((region) => !isMinor(region))
  return {
    olderName,
    newerName,
    alignment: alignment ?? null,
    changes: changes.length > 0 ? changes : ranked,
    minor: changes.length > 0 ? ranked.filter(isMinor) : [],
    summary,
  }
}

/** The older sheet drawn into the newer page's box: shares of a page become shares of that box. */
export function olderTransform(alignment: CompareAlignment | null, width: number, height: number): string {
  if (!alignment || width === 0 || height === 0) return 'none'
  const [a, b, c, d, e, f] = alignment
  return `matrix(${[a, (b * height) / width, (c * width) / height, d, e * width, f * height].join(', ')})`
}

export interface Zoom {
  scale: number
  x: number
  y: number
}

export const WHOLE_SHEET: Zoom = { scale: 1, x: 0, y: 0 }

const LARGEST_ZOOM = 6
const SHARE_OF_FRAME = 0.45

const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The zoom that puts a change in the middle of the frame, as shares of the sheet moved up and left. */
export function zoomOnto({ x, y, w, h }: Pick<CompareRegion, 'x' | 'y' | 'w' | 'h'>): Zoom {
  const scale = between(SHARE_OF_FRAME / Math.max(w, h), 1, LARGEST_ZOOM)
  const most = scale - 1
  return {
    scale,
    x: between((x + w / 2) * scale - 0.5, 0, most),
    y: between((y + h / 2) * scale - 0.5, 0, most),
  }
}
