import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import { storedSourceList, withSourceList } from '@/features/chat/lib/citations/source-list'
import { stripDirectives, type ProjectKey } from '@/lib/text/answer-directives'
import { stripCardMarkers, viewCardLabels } from '@/lib/text/card-markers'

export const VERIFICATION_MARKERS = {
  '[nicht wörtlich in der Quelle belegt]': '(quote not found verbatim in the source)',
  '[Beleg nicht verifiziert]': '(citation not verified)',
} as const

const SOURCES_HEADING = 'Sources'
const UNTITLED_SOURCE = 'Untitled source'

export interface AgentAnswerOptions {
  projectValue?: (key: ProjectKey) => string | null
  cards?: unknown
  citations?: unknown
  answeredAt?: Date | string
  styles?: CitationStylePayload
}

export function answerTextForAgent(content: string, options: AgentAnswerOptions = {}): string {
  let text = content
  for (const [marker, plain] of Object.entries(VERIFICATION_MARKERS)) text = text.split(marker).join(plain)
  const prose = stripDirectives(stripCardMarkers(text, viewCardLabels(options.cards)), {
    projectValue: options.projectValue,
  })
  const answeredAt = options.answeredAt ? new Date(options.answeredAt) : new Date()
  const sources = storedSourceList(options.citations, answeredAt, { untitled: UNTITLED_SOURCE, styles: options.styles })
  return withSourceList(prose, sources, SOURCES_HEADING)
}
