import type { CallToolResult } from '@modelcontextprotocol/client'
import { byImportance, isMinor, parseRevisionVisualChanges, type CompareAlignment, type CompareRegion, type NameAgainstTitleBlock } from '@/lib/documents/revision-compare-types'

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
  /** Places that changed beyond the ones the comparison marks. */
  unmarked: number
  summary: string[]
  indexDisagreements: NameAgainstTitleBlock[]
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
  const { regions, summary, alignment, facts, index_disagreements: indexDisagreements = [] } = parseRevisionVisualChanges(raw)
  const ranked = byImportance(regions)
  const changes = ranked.filter((region) => !isMinor(region))
  return {
    olderName,
    newerName,
    alignment: alignment ?? null,
    changes: changes.length > 0 ? changes : ranked,
    minor: changes.length > 0 ? ranked.filter(isMinor) : [],
    unmarked: facts?.unmarked ?? 0,
    summary,
    indexDisagreements,
  }
}

/** The older sheet drawn into the newer page's box: shares of a page become shares of that box. */
export function olderTransform(alignment: CompareAlignment | null, width: number, height: number): string {
  if (!alignment || width === 0 || height === 0) return 'none'
  const [a, b, c, d, e, f] = alignment
  return `matrix(${[a, (b * height) / width, (c * width) / height, d, e * width, f * height].join(', ')})`
}
