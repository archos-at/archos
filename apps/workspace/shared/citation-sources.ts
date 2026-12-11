import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import { splitReportSources } from '@/features/layout/lib/report-citations'
import { sourceLine } from '@/shared/citation-style'
import { FALLBACK_CITATION_STYLES } from '@/shared/citation-style-fallback'
import { looksLikeFileName, personDocumentName } from '@/features/chat/lib/document-names'
import { buildCitationModel } from '@/features/chat/lib/citations/build'
import { citationNumbers, citedLoci, isHttpUrl, locusNumbers, refHost, refPage, refPages, type CitationRef, type CitedDocument } from '@/features/chat/lib/citations/model'
import { decodeCitations } from '@/features/chat/lib/citations/persistence'
import { answerDocuments, bibliographyRows } from '@/features/chat/lib/citations/views'

export interface SourceListEntry {
  number?: number
  label: string
  url?: string
}

export interface SourceListOptions {
  untitled: string
  styles?: CitationStylePayload
  now?: Date
}

export interface SourceLabelOptions extends SourceListOptions {
  withUrl?: boolean
}

const HASH_TOKEN = /(?:^|[^0-9a-z])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{10,}(?![0-9a-z])/i

const isPersonName = (text: string | undefined | null): text is string =>
  !!text?.trim() && !looksLikeFileName(text) && !HASH_TOKEN.test(text)

const outboundUrl = (document: CitedDocument): string | undefined =>
  document.url && isHttpUrl(document.url) ? document.url : undefined

export const sourceTitle = (document: CitedDocument, untitled: string): string => {
  const designation = document.line?.designation
  const title = [document.title, designation, personDocumentName(document.fileName)].find(isPersonName)?.trim()
  if (!title) return untitled
  const edition = document.line?.edition_label?.trim()
  return edition && !title.toLowerCase().includes(edition.toLowerCase()) ? `${title}, ${edition}` : title
}

export const sourceLabel = (ref: CitationRef, options: SourceLabelOptions): string => {
  const { document, locus } = ref
  const fileName = personDocumentName(document.fileName) ? document.fileName : undefined
  const url = options.withUrl ? outboundUrl(document) : undefined
  return sourceLine(
    {
      id: document.id,
      title: sourceTitle(document, options.untitled),
      ...(fileName && { fileName }),
      ...(url && { url }),
      kind: document.kind,
      lane: document.lane,
      laneLabel: document.laneLabel,
      authority: document.authority,
      tint: document.tint,
      origin: document.origin,
      line: document.line,
      host: refHost(ref),
      locus: locus?.clause,
      page: refPage(ref),
      pages: locus ? undefined : refPages(ref),
    },
    options.now ?? new Date(),
    options.styles ?? FALLBACK_CITATION_STYLES
  )
}

const entryOf = (ref: CitationRef, number: number | undefined, options: SourceListOptions): SourceListEntry => {
  const url = outboundUrl(ref.document)
  return { ...(number !== undefined && { number }), label: sourceLabel(ref, options), ...(url && { url }) }
}

export const sourceListEntries = (documents: CitedDocument[], options: SourceListOptions): SourceListEntry[] => {
  const listed = answerDocuments(documents)
  const rows = bibliographyRows(listed)
  const entries: SourceListEntry[] = []
  const numbers = new Set<number>()
  for (const row of rows) {
    if (numbers.has(row.number)) continue
    numbers.add(row.number)
    entries.push(entryOf({ document: row.document, locus: row.locus }, row.number, options))
  }
  const claimed = new Set(rows.map((row) => row.document.id))
  for (const document of listed) if (!claimed.has(document.id)) entries.push(entryOf({ document }, undefined, options))
  return entries
}

export const storedSourceList = (citations: unknown, answeredAt: Date, options: SourceListOptions): SourceListEntry[] => {
  const decoded = decodeCitations(citations, answeredAt)
  if (!decoded) return []
  return sourceListEntries(buildCitationModel({ citations: decoded }), { now: answeredAt, ...options })
}

export interface CitedSourceFacts {
  storedDocumentId?: string
  kind: string
}

export interface KeptSource {
  label: string
  numbers: readonly number[]
}

export const storedSourcesKept = (
  citations: unknown,
  answeredAt: Date,
  options: SourceListOptions,
  keep: (source: CitedSourceFacts) => boolean
): KeptSource[] => {
  const decoded = decodeCitations(citations, answeredAt)
  if (!decoded) return []
  const kept = new Map<string, Set<number>>()
  for (const document of buildCitationModel({ citations: decoded })) {
    if (!keep({ storedDocumentId: document.storedDocumentId, kind: document.kind })) continue
    const loci = citedLoci(document)
    const unplaced = citationNumbers(document).filter((number) => !loci.some((locus) => locusNumbers(locus).includes(number)))
    loci.forEach((locus, index) => {
      const label = sourceLabel({ document, locus }, { now: answeredAt, ...options })
      const numbers = kept.get(label) ?? new Set<number>()
      for (const number of locusNumbers(locus)) numbers.add(number)
      if (index === 0) for (const number of unplaced) numbers.add(number)
      kept.set(label, numbers)
    })
  }
  return [...kept].map(([label, numbers]) => ({ label, numbers: [...numbers].sort((a, b) => a - b) }))
}

export const sourceListLine = (entry: SourceListEntry): string => {
  const head = entry.number !== undefined ? `[${entry.number}] ${entry.label}` : `- ${entry.label}`
  return entry.url ? `${head} — ${entry.url}` : head
}

export const sourceListMarkdown = (entries: SourceListEntry[], heading: string): string =>
  entries.length > 0 ? `## ${heading}\n\n${entries.map(sourceListLine).join('\n')}` : ''

export const withSourceList = (markdown: string, entries: SourceListEntry[], heading: string): string => {
  if (entries.length === 0) return markdown
  const split = splitReportSources(markdown, { unnumbered: true })
  const body = split.body.trimEnd()
  const list = sourceListMarkdown(entries, split.heading ?? heading)
  return body.trim() ? `${body}\n\n${list}` : list
}
