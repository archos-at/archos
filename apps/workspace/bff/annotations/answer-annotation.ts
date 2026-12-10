import 'server-only'
import { ApiError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { citationStylesFor } from '@/lib/citations/style'
import { findMessageInConversation } from '@/lib/conversations/repository'
import { getAccessibleDocument } from '@/lib/documents/access'
import { requireResourceAccess } from '@/lib/sharing/access'
import { isUuid } from '@/lib/ids'
import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import { stripDirectives } from '@/lib/text/answer-directives'
import { stripCardMarkers, viewCardLabels } from '@/lib/text/card-markers'
import { sourceLabel } from '@/shared/citation-sources'
import { buildCitationModel } from '@/features/chat/lib/citations/build'
import { citedLoci, type CitedDocument } from '@/features/chat/lib/citations/model'
import { decodeCitations } from '@/features/chat/lib/citations/persistence'
import type { AnnotationActor } from './annotation-access'
import { MAX_ANNOTATION_BODY, type AnnotationView } from './types'
import { createAnnotation } from './service'
import type { AnswerAnnotationRequest, AnswerPlace } from './answer-annotation-wire'

export const ANSWER_ORIGIN = 'answer'

export interface AnswerAnnotationDraft {
  documentId: string
  versionId: string | null
  body: string
  place: AnswerPlace | null
}

const POINT_CHARS = 600
const UNTITLED = 'Untitled source'
const PUBLIC_KINDS: ReadonlySet<string> = new Set(['building_law', 'web'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const plain = (paragraph: string): string =>
  paragraph
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

function clipAtSentence(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, max - 1).trimEnd()}…`
}

export function answerPoint(content: string, cards: unknown): string {
  const prose = stripDirectives(stripCardMarkers(content, viewCardLabels(cards)))
  const lead = prose
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block && !block.startsWith('#') && !block.startsWith('|') && !block.startsWith('```'))
  return lead ? clipAtSentence(plain(lead), POINT_CHARS) : ''
}

const sharedWithReaders = (document: CitedDocument, documentId: string): boolean =>
  document.storedDocumentId === documentId || PUBLIC_KINDS.has(document.kind)

export function answerSources(
  metadata: unknown,
  answeredAt: Date,
  documentId: string,
  styles?: CitationStylePayload
): string {
  const citations = decodeCitations(isRecord(metadata) ? metadata.citations : undefined, answeredAt)
  if (!citations) return ''
  const labels = buildCitationModel({ citations })
    .filter((document) => sharedWithReaders(document, documentId))
    .flatMap((document) => citedLoci(document).map((locus) => sourceLabel({ document, locus }, { untitled: UNTITLED, now: answeredAt, styles })))
  return [...new Set(labels)].join(' · ')
}

interface LookItemLike {
  origin?: unknown
  letter?: unknown
  page?: unknown
  region?: unknown
  point?: unknown
}

const numbers = (value: unknown, length: number): number[] | null =>
  Array.isArray(value) && value.length === length && value.every((n) => typeof n === 'number') ? (value as number[]) : null

function placeOf(item: LookItemLike): AnswerPlace | null {
  if (typeof item.page !== 'number') return null
  const point = numbers(item.point, 2)
  if (point) return { page: item.page, shape: 'point', x: point[0], y: point[1], w: null, h: null }
  const box = numbers(item.region, 4)
  return box ? { page: item.page, shape: 'region', x: box[0], y: box[1], w: box[2], h: box[3] } : null
}

export function firstAnswerPlace(cards: unknown, documentId: string): AnswerPlace | null {
  const looks = Array.isArray(cards) ? cards.filter(isRecord) : []
  const items = looks
    .filter((card) => card.type === 'look' && isRecord(card.document) && card.document.id === documentId)
    .flatMap((card) => (Array.isArray(card.items) ? (card.items as LookItemLike[]) : []))
    .filter((item) => item.origin === 'answer' && typeof item.letter === 'string')
    .sort((a, b) => String(a.letter).localeCompare(String(b.letter)))
  return items.map(placeOf).find((place) => place !== null) ?? null
}

async function readableDocument(session: AuthorizedSession, documentId: string) {
  try {
    return await getAccessibleDocument(session, documentId, 'read')
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) throw new NotFoundError()
    throw error
  }
}

export async function answerAnnotationDraft(
  session: AuthorizedSession,
  conversationId: string,
  messageId: string,
  documentId: string
): Promise<AnswerAnnotationDraft> {
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')
  const message = isUuid(messageId) ? await findMessageInConversation(conversationId, messageId) : null
  if (!message || message.role !== 'assistant') throw new NotFoundError('No answer of this conversation has that id.')
  const doc = await readableDocument(session, documentId)
  const metadata = isRecord(message.metadata) ? message.metadata : {}
  const styles = (await citationStylesFor(session.organizationId)) ?? undefined
  const point = answerPoint(message.content, metadata.cards)
  const sources = answerSources(metadata, new Date(message.createdAt), doc.id, styles)
  const body = [point, sources].filter(Boolean).join('\n\n').slice(0, MAX_ANNOTATION_BODY)
  return { documentId: doc.id, versionId: doc.publishedVersionId ?? null, body, place: firstAnswerPlace(metadata.cards, doc.id) }
}

export async function setAnswerAsAnnotation(
  session: AuthorizedSession,
  conversationId: string,
  messageId: string,
  input: AnswerAnnotationRequest,
  actor: AnnotationActor
): Promise<{ annotation: AnnotationView }> {
  const draft = await answerAnnotationDraft(session, conversationId, messageId, input.documentId)
  const place = input.place ?? draft.place
  if (!place) {
    throw new UnprocessableError('The answer names no place on this document: send place, the spot on the page to set it at.')
  }
  const body = input.body ?? draft.body
  if (!body) throw new UnprocessableError('The answer has no text to set: send body.')
  const mark = { ...place, kind: 'defect' as const, body, ...(input.mentions && { mentions: input.mentions }) }
  return createAnnotation(session, draft.documentId, mark, actor, ANSWER_ORIGIN)
}
