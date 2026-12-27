import type { Translator } from '@/i18n/translate'
import type { Locale } from '@/i18n/config'
import { compact, labelled, type DocBlock, type DocRun } from './blocks'
import { legalBasisBlocks } from './excerpts'
import type { QuoteStamp } from '@/lib/conversations/message-quote-stamps'
import { cardsBlocks } from './cards'
import { findingsBlocks } from './findings'
import { answerReferences, type ReferenceEntry } from './citations'
import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import { OFFICE_TIME_ZONE } from '@/lib/format'
import { markdownToBlocks } from './markdown'

const CAPPED_REASON_COPY = {
  ungrounded: 'ungrounded',
  quote_unverified: 'quoteUnverified',
  law_unsettled: 'lawUnsettled',
  open_point: 'openPoint',
} as const
export const EXPORTED_CAPPED_REASONS = Object.keys(CAPPED_REASON_COPY) as [
  ExportedCappedReason,
  ...ExportedCappedReason[],
]
export type ExportedCappedReason = keyof typeof CAPPED_REASON_COPY

export interface AnswerConfidence {
  level: 'low' | 'medium' | 'high'
  reason?: string
  cappedReason?: ExportedCappedReason
}

export interface AnswerDocumentInput {
  conversationTitle?: string | null
  projectName?: string | null
  question?: string | null
  answer: string
  createdAt?: Date | null
  citations?: unknown
  citationStyles?: CitationStylePayload
  cards?: unknown
  quoteStamps?: readonly QuoteStamp[]
  findings?: unknown
  confidence?: AnswerConfidence | null
  timeZone?: string
}

const createdFact = (createdAt: Date, t: Translator, locale: Locale, timeZone: string = OFFICE_TIME_ZONE): DocBlock =>
  labelled(t('createdAt'), new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone }).format(createdAt))

const referenceParagraph = (entry: ReferenceEntry): DocBlock => {
  const runs: DocRun[] = [
    { text: entry.number !== undefined ? `[${entry.number}] ` : '– ', bold: true },
    { text: entry.label },
  ]
  if (entry.page) runs.push({ text: `, ${entry.page}` })
  if (entry.note) runs.push({ text: ` — ${entry.note}`, italic: true })
  if (entry.url) runs.push({ text: `\n${entry.url}` })
  return { kind: 'paragraph', runs }
}

const confidenceBlocks = (confidence: AnswerConfidence, t: Translator): DocBlock[] => {
  const level = t(`confidenceLevels.${confidence.level}`)
  const blocks: DocBlock[] = [labelled(t('confidence'), level)]
  if (confidence.cappedReason) {
    const key = CAPPED_REASON_COPY[confidence.cappedReason]
    blocks.push({
      kind: 'paragraph',
      runs: [{ text: t(`confidenceCapped.${key}`) }],
      style: 'meta',
    })
  }
  if (confidence.reason?.trim()) {
    blocks.push({
      kind: 'paragraph',
      runs: [
        { text: `${t('confidenceReason')}: `, bold: true },
        { text: confidence.reason.trim() },
      ],
      style: 'meta',
    })
  }
  return blocks
}

export function buildAnswerDocument(
  input: AnswerDocumentInput,
  t: Translator,
  locale: Locale
): DocBlock[] {
  const { body, references } = answerReferences(
    input.answer ?? '',
    { citations: input.citations, answeredAt: input.createdAt, styles: input.citationStyles },
    t
  )

  const title = input.conversationTitle?.trim() || t('documentTitle')

  const question = input.question?.trim()
  const questionSection: (DocBlock | null)[] = question
    ? [
        { kind: 'heading', level: 2, text: t('question') },
        { kind: 'paragraph', runs: [{ text: question }], style: 'quote' },
      ]
    : []

  const prose = markdownToBlocks(body, t)
  const answerSection: (DocBlock | null)[] =
    prose.length > 0 ? [{ kind: 'heading', level: 2, text: t('answer') }, ...prose] : []

  const confidence = input.confidence ? confidenceBlocks(input.confidence, t) : []

  const legalBasis = legalBasisBlocks(body, references, t, input.quoteStamps)

  const findings = findingsBlocks(input.findings, t)
  const cards = cardsBlocks(input.cards, t)
  const cardSection: DocBlock[] =
    cards.length > 0 ? [{ kind: 'heading', level: 2, text: t('findings') }, ...cards] : []

  const sourceSection: DocBlock[] =
    references.length > 0
      ? [{ kind: 'heading', level: 2, text: t('sources') }, ...references.map(referenceParagraph)]
      : []

  const projectName = input.projectName?.trim()
  return compact([
    { kind: 'heading', level: 1, text: title },
    projectName ? labelled(t('project'), projectName) : null,
    input.createdAt ? createdFact(input.createdAt, t, locale, input.timeZone) : null,
    ...questionSection,
    ...answerSection,
    ...confidence,
    ...legalBasis,
    ...findings,
    ...cardSection,
    ...sourceSection,
  ])
}
