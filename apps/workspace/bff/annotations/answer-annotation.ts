import 'server-only'
import { ApiError, ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { citationStylesFor } from '@/lib/citations/style'
import { findMessageInConversation } from '@/lib/conversations/repository'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import { firstAnswerPlace as firstSharedPlace, type AnswerPlace as SharedPlace, type AnswerScope, type PlanRevision } from '@/shared/cards/answer-places'
import { requireResourceAccess } from '@/lib/sharing/access'
import { isUuid } from '@/lib/ids'
import type { CitationStylePayload } from '@/lib/base-knowledge/wire/citation-style'
import { stripDirectives } from '@/lib/text/answer-directives'
import { stripCardMarkers, viewCardLabels } from '@/lib/text/card-markers'
import { storedSourcesKept, type CitedSourceFacts, type KeptSource } from '@/shared/citation-sources'
import { annotatable, type AnnotationActor } from './annotation-access'
import { AnswerAlreadySetError, findAnswerAnnotation } from './answer-annotation-repository'
import { MAX_ANNOTATION_BODY, type AnnotationView } from './types'
import { createAnnotation } from './service'
import { VersionMovedError } from './version-guard'
import { ANSWER_REFUSAL, type AnswerAnnotationRequest, type AnswerPlace } from './answer-annotation-wire'

export interface AnswerAnnotationSet {
  id: string
  number: number
}

export interface AnswerAnnotationDraft {
  documentId: string
  versionId: string | null
  body: string
  place: AnswerPlace | null
  canSet: boolean
  alreadySet: AnswerAnnotationSet | null
}

const ANSWER_KIND = 'defect'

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

const CITATION_MARKER = /(?<![ \t])[ \t]*\[(\d+)\]/g

const withNamedMarkers = (text: string, named: ReadonlySet<number>): string =>
  text.replace(CITATION_MARKER, (marker, number: string) => (named.has(Number(number)) ? marker : ''))

export function answerPoint(content: string, cards: unknown, named: ReadonlySet<number>): string {
  const prose = stripDirectives(stripCardMarkers(content, viewCardLabels(cards)))
  const lead = prose
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block && !block.startsWith('#') && !block.startsWith('|') && !block.startsWith('```'))
  return lead ? clipAtSentence(plain(withNamedMarkers(lead, named)), POINT_CHARS) : ''
}

const sharedWithReaders =
  (documentId: string) =>
  (source: CitedSourceFacts): boolean =>
    source.storedDocumentId === documentId || PUBLIC_KINDS.has(source.kind)

export interface AnswerSources {
  line: string
  named: ReadonlySet<number>
}

const SOURCE_GAP = ' · '
const PARAGRAPH = '\n\n'

const namedIn = (sources: readonly KeptSource[]): ReadonlySet<number> => new Set(sources.flatMap((source) => source.numbers))

function fitted(sources: readonly KeptSource[], room: number): AnswerSources {
  const kept: KeptSource[] = []
  let length = 0
  for (const source of sources) {
    const grown = length + (kept.length > 0 ? SOURCE_GAP.length : 0) + source.label.length
    if (grown > room) continue
    kept.push(source)
    length = grown
  }
  return { line: kept.map((source) => source.label).join(SOURCE_GAP), named: namedIn(kept) }
}

function sharedSources(metadata: unknown, answeredAt: Date, documentId: string, styles?: CitationStylePayload): KeptSource[] {
  const citations = isRecord(metadata) ? metadata.citations : undefined
  return storedSourcesKept(citations, answeredAt, { untitled: UNTITLED, styles }, sharedWithReaders(documentId))
}

export function answerSources(
  metadata: unknown,
  answeredAt: Date,
  documentId: string,
  styles?: CitationStylePayload
): AnswerSources {
  return fitted(sharedSources(metadata, answeredAt, documentId, styles), Number.POSITIVE_INFINITY)
}

export function answerBody(
  content: string,
  metadata: Record<string, unknown>,
  answeredAt: Date,
  documentId: string,
  styles?: CitationStylePayload
): string {
  const sources = sharedSources(metadata, answeredAt, documentId, styles)
  const point = answerPoint(content, metadata.cards, namedIn(sources))
  const { line, named } = fitted(sources, MAX_ANNOTATION_BODY - (point ? point.length + PARAGRAPH.length : 0))
  return [withNamedMarkers(point, named), line].filter(Boolean).join(PARAGRAPH)
}

const toWire = ({ page, box: [x, y, w, h], point }: SharedPlace): AnswerPlace =>
  point ? { page, shape: 'point', x: point[0], y: point[1], w: null, h: null } : { page, shape: 'region', x, y, w, h }

export function firstAnswerPlace(cards: unknown, scope: AnswerScope): AnswerPlace | null {
  const place = firstSharedPlace(cards, scope)
  return place ? toWire(place) : null
}

async function currentRevision(organizationId: string, documentId: string, versionId: string | null): Promise<PlanRevision | null> {
  const version = versionId ? await findDocumentVersion(versionId, documentId, organizationId) : null
  return version ? { versionId: version.id, from: version.publishedAt ?? version.createdAt, until: null } : null
}

async function readableDocument(session: AuthorizedSession, documentId: string) {
  try {
    return await getAccessibleDocument(session, documentId, 'read')
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) throw new NotFoundError()
    throw error
  }
}

interface AnswerAnnotationFacts {
  draft: AnswerAnnotationDraft
  readElsewhere: boolean
}

async function readAnswerAnnotation(
  session: AuthorizedSession,
  conversationId: string,
  messageId: string,
  documentId: string
): Promise<AnswerAnnotationFacts> {
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')
  const message = isUuid(messageId) ? await findMessageInConversation(conversationId, messageId) : null
  if (!message || message.role !== 'assistant') throw new NotFoundError('No answer of this conversation has that id.')
  const doc = await readableDocument(session, documentId)
  const metadata = isRecord(message.metadata) ? message.metadata : {}
  const answeredAt = new Date(message.createdAt)
  const versionId = doc.publishedVersionId ?? null
  const [styles, revision, canSet, set] = await Promise.all([
    citationStylesFor(session.organizationId),
    currentRevision(session.organizationId, doc.id, versionId),
    annotatable(doc) ? canWriteDocument(session, doc.id) : Promise.resolve(false),
    findAnswerAnnotation(session.organizationId, doc.id, message.id),
  ])
  const body = answerBody(message.content, metadata, answeredAt, doc.id, styles ?? undefined)
  const place = firstAnswerPlace(metadata.cards, { documentId: doc.id, answeredAt, revision })
  const readElsewhere = !place && firstAnswerPlace(metadata.cards, { documentId: doc.id, answeredAt, revision: null }) !== null
  return { draft: { documentId: doc.id, versionId, body, place, canSet, alreadySet: set }, readElsewhere }
}

export async function answerAnnotationDraft(
  session: AuthorizedSession,
  conversationId: string,
  messageId: string,
  documentId: string
): Promise<AnswerAnnotationDraft> {
  return (await readAnswerAnnotation(session, conversationId, messageId, documentId)).draft
}

const versionChanged = (versionId: string | null): ConflictError =>
  new ConflictError('The document has a newer version than the one on screen: open it again and set the annotation there.', {
    reason: ANSWER_REFUSAL.versionChanged,
    versionId,
  })

const alreadySet = (set: AnswerAnnotationSet): ConflictError =>
  new ConflictError(`This answer is already annotation ${set.number} on this document.`, {
    reason: ANSWER_REFUSAL.alreadySet,
    annotationId: set.id,
    number: set.number,
  })

export async function setAnswerAsAnnotation(
  session: AuthorizedSession,
  conversationId: string,
  messageId: string,
  input: AnswerAnnotationRequest,
  actor: AnnotationActor
): Promise<{ annotation: AnnotationView }> {
  const { draft, readElsewhere } = await readAnswerAnnotation(session, conversationId, messageId, input.documentId)
  if (draft.alreadySet) throw alreadySet(draft.alreadySet)
  if (input.versionId && input.versionId !== draft.versionId) throw versionChanged(draft.versionId)
  const place = input.place ?? draft.place
  if (!place) {
    throw readElsewhere
      ? new ConflictError(
          'The answer named its places on another version of this document: send place, the spot on the current version.',
          { reason: ANSWER_REFUSAL.versionChanged, versionId: draft.versionId }
        )
      : new UnprocessableError(
          'The answer names no place on this document and its question framed none: send place, the spot on the page to set it at.',
          { reason: ANSWER_REFUSAL.noPlace }
        )
  }
  const body = input.body ?? draft.body
  if (!body) throw new UnprocessableError('The answer has no text to set: send body.', { reason: ANSWER_REFUSAL.noText })
  const { kind, mentions, title, assigneeUserId, dueOn, photoIds } = input
  const versionId = draft.versionId ?? undefined
  const mark = { ...place, versionId, kind: kind ?? ANSWER_KIND, body, ...(mentions && { mentions }), title, assigneeUserId, dueOn, photoIds }
  try {
    return await createAnnotation(session, draft.documentId, mark, actor, { answerMessageId: messageId, versionId: draft.versionId })
  } catch (error) {
    if (error instanceof VersionMovedError) throw versionChanged(null)
    if (!(error instanceof AnswerAlreadySetError)) throw error
    const set = await findAnswerAnnotation(session.organizationId, draft.documentId, messageId)
    throw set ? alreadySet(set) : error
  }
}
