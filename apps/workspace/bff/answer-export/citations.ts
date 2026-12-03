import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import type { Translator } from '@/i18n/translate'
import { storedSourceList } from '@/features/chat/lib/citations/source-list'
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

export function splitProse(markdown: string): ProseSplit {
  const split = splitReportSources(markdown)
  return {
    body: split.body,
    references: split.entries.map((entry) => ({ number: entry.number, label: entry.markdown })),
  }
}

export function answerReferences(markdown: string, stored: StoredCitations, t: Translator): ProseSplit {
  const { body, references: written } = splitProse(markdown)
  const verified = referencesFromStored(stored, t)
  return { body, references: verified.length > 0 ? verified : written }
}
