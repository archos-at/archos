import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import type { Translator } from '@/i18n/translate'
import { storedSourceList } from '@/shared/citation-sources'
import { splitReportSources } from '@/features/layout/lib/report-citations'

export interface ReferenceEntry {
  number?: number
  label: string
  page?: string
  note?: string
  url?: string
}

export interface StoredCitations {
  citations: unknown
  answeredAt?: Date | null
  styles?: CitationStylePayload
}

export function referencesFromStored(stored: StoredCitations, t: Translator): ReferenceEntry[] {
  return storedSourceList(stored.citations, stored.answeredAt ?? new Date(), {
    untitled: t('untitledSource'),
    styles: stored.styles,
  })
}

export interface ProseSplit {
  body: string
  references: ReferenceEntry[]
}

export function splitProse(markdown: string, options: { unnumbered?: boolean } = {}): ProseSplit {
  const split = splitReportSources(markdown, options)
  return {
    body: split.body,
    references: split.entries.map((entry) => ({ number: entry.number, label: entry.markdown })),
  }
}

export function answerReferences(markdown: string, stored: StoredCitations, t: Translator): ProseSplit {
  const verified = referencesFromStored(stored, t)
  if (verified.length > 0) return { body: splitProse(markdown, { unnumbered: true }).body, references: verified }
  return splitProse(markdown)
}
