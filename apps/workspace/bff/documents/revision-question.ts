import 'server-only'
import { ApiError, ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { listBatchDocuments } from '@/lib/upload-batches/repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { findDocumentForSession, getAccessibleDocument } from './access'
import { canWriteDocument } from './can-write'
import type { RevisionQuestion, RevisionQuestionAnswer, RevisionQuestionAnswerInput, RevisionQuestionPair } from './document-wire'
import { hasPassedScreening, type DocumentReader } from './document-reader'
import { storedFilingChoice, type FilingChoice } from './filing-choice'
import { forgetChosenRevision } from './repository/person-facts'
import type { RevisionLinks } from './revision-links'
import { loadRevisionLinks } from './revision-links-loader'
import { setRevisionLink, type RevisionLinkResult } from './revision-service'

export const REVISION_QUESTION_MAX_SHEETS = 40

export const CHOICE_OUTLIVES_ITS_JOB_MS = 60 * 60_000

export type { RevisionQuestion, RevisionQuestionAnswer, RevisionQuestionPair }

const bothSides = (linked: RevisionLinkResult): RevisionQuestionAnswer['revisions'] => [
  { id: linked.id, revision: linked.revision },
  { id: linked.older.id, revision: linked.older.revision },
]

type Suggestion = NonNullable<RevisionLinks['suggestion']>

const askable = (doc: Document): boolean => hasPassedScreening(doc) && doc.lifecycle === 'active' && doc.scope !== 'session'

async function openSuggestions(
  session: AuthorizedSession,
  docs: readonly Document[],
  reader: DocumentReader,
): Promise<Map<string, Suggestion>> {
  const facts = await loadRevisionLinks(session, docs, reader)
  const open = new Map<string, Suggestion>()
  for (const doc of docs) {
    const own = facts.get(doc.id)
    if (own?.suggestion && own.supersedes.length === 0 && own.suggestion.of.id !== doc.id) open.set(doc.id, own.suggestion)
  }
  return open
}

async function batchOf(organizationId: string, batchId: string | null, reader: DocumentReader): Promise<Document[]> {
  return batchId ? (await listBatchDocuments(organizationId, batchId, reader)).filter(askable) : []
}

async function setSheets(
  session: AuthorizedSession,
  doc: Document,
  older: Document,
  reader: DocumentReader,
): Promise<RevisionQuestionPair[]> {
  const own = { newerId: doc.id, olderId: older.id }
  if (!doc.uploadBatchId || !older.uploadBatchId || doc.uploadBatchId === older.uploadBatchId) return [own]
  const [siblings, olders] = await Promise.all([
    batchOf(session.organizationId, doc.uploadBatchId, reader),
    batchOf(session.organizationId, older.uploadBatchId, reader),
  ])
  const olderSet = new Set(olders.map((row) => row.id))
  const others = siblings.filter((row) => row.id !== doc.id).slice(0, REVISION_QUESTION_MAX_SHEETS - 1)
  const suggested = await openSuggestions(session, others, reader)
  const taken = new Set([older.id])
  const sheets = [own]
  for (const row of others) {
    const of = suggested.get(row.id)?.of.id
    if (!of || !olderSet.has(of) || taken.has(of)) continue
    taken.add(of)
    sheets.push({ newerId: row.id, olderId: of })
  }
  return sheets
}

async function askableOlder(session: AuthorizedSession, doc: Document, olderId: string): Promise<Document | null> {
  const older = await findDocumentForSession(session, olderId)
  if (!older || !askable(older) || older.collectionName !== doc.collectionName) return null
  const [writesNewer, writesOlder] = await Promise.all([canWriteDocument(session, doc.id), canWriteDocument(session, older.id)])
  return writesNewer && writesOlder ? older : null
}

const choiceFailed = (doc: Document, choice: FilingChoice): boolean =>
  choice.revisionLinkFailed === true || Date.now() - new Date(doc.createdAt).getTime() > CHOICE_OUTLIVES_ITS_JOB_MS

async function chosenAtUpload(
  session: AuthorizedSession,
  doc: Document,
  olderId: string,
  reader: DocumentReader,
): Promise<RevisionQuestion | null> {
  const older = await askableOlder(session, doc, olderId)
  if (!older) return null
  const own = (await loadRevisionLinks(session, [doc], reader)).get(doc.id)
  if (own?.supersedes.some((ref) => ref.id === older.id)) {
    await forgetChosenRevision(session.organizationId, doc.id)
    return null
  }
  return {
    older: { id: older.id, filename: older.filename },
    basis: 'upload',
    reason: 'Beim Hochladen als neue Fassung gewählt, aber noch nicht verknüpft.',
    sheets: [{ newerId: doc.id, olderId: older.id }],
  }
}

export async function revisionQuestionOf(session: AuthorizedSession, documentId: string): Promise<RevisionQuestion | null> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  if (!askable(doc)) return null
  const reader = await shelfReaderFor(session, doc)
  const choice = storedFilingChoice(doc)
  if (choice?.revisionOfId) {
    if (!choiceFailed(doc, choice)) return null
    const chosen = await chosenAtUpload(session, doc, choice.revisionOfId, reader)
    if (chosen) return chosen
  }
  const suggestion = (await openSuggestions(session, [doc], reader)).get(doc.id)
  if (!suggestion) return null
  const older = await askableOlder(session, doc, suggestion.of.id)
  if (!older) return null
  return {
    older: { id: older.id, filename: suggestion.of.filename },
    basis: suggestion.basis,
    reason: suggestion.reason,
    sheets: await setSheets(session, doc, older, reader),
  }
}

export async function answerRevisionQuestion(
  session: AuthorizedSession,
  documentId: string,
  input: RevisionQuestionAnswerInput,
  request: Request,
): Promise<RevisionQuestionAnswer> {
  await getAccessibleDocument(session, documentId, 'write')
  const question = await revisionQuestionOf(session, documentId)
  if (!question) return { answer: input.answer, answered: [], skipped: [], revisions: [] }
  if (question.older.id !== input.older) {
    throw new ConflictError('The question names another earlier revision now', { reason: 'question_changed', older: question.older.id })
  }
  const linked = input.answer === 'yes'
  const [own, ...rest] = question.sheets
  const ownLink = await setRevisionLink(session, own.newerId, own.olderId, linked, request, 'plan')
  const answer: RevisionQuestionAnswer = { answer: input.answer, answered: [own], skipped: [], revisions: bothSides(ownLink) }
  for (const pair of rest) {
    try {
      const link = await setRevisionLink(session, pair.newerId, pair.olderId, linked, request, 'plan')
      answer.answered.push(pair)
      answer.revisions.push(...bothSides(link))
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      answer.skipped.push({ ...pair, reason: error.code })
    }
  }
  return answer
}
