import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import { stripDirectives, type StripOptions } from '@/lib/text/answer-directives'
import { stripCardMarkers, type CardMarkerLabel } from '@/lib/text/card-markers'
import { sourceListEntries, sourceListMarkdown, withSourceList } from '@/shared/citation-sources'
import { answerDocuments, type CitedDocument } from './citations'

export { stripCardMarkers }

export interface AnswerSourceLabels {
  heading: string
  untitled: string
  styles?: CitationStylePayload
}

export const sourcesMarkdown = (documents: CitedDocument[], labels: AnswerSourceLabels): string =>
  sourceListMarkdown(sourceListEntries(documents, labels), labels.heading)

export const hasCopyableSources = (documents: CitedDocument[]): boolean =>
  answerDocuments(documents).length > 0

export interface AnswerSources {
  documents: CitedDocument[]
  labels: AnswerSourceLabels
}

export const answerMarkdown = (
  content: string,
  strip?: StripOptions,
  cardLabel?: CardMarkerLabel,
  sources?: AnswerSources
): string => {
  const prose = stripDirectives(stripCardMarkers(content, cardLabel), strip)
  if (!sources) return prose
  return withSourceList(prose, sourceListEntries(sources.documents, sources.labels), sources.labels.heading)
}

export const answerMarkdownWithSources = (
  body: string,
  documents: CitedDocument[],
  labels: AnswerSourceLabels,
  strip?: StripOptions,
  cardLabel?: CardMarkerLabel
): string => answerMarkdown(body, strip, cardLabel, { documents, labels })
