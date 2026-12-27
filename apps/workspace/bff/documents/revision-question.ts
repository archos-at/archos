import 'server-only'
import { ApiError, ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { listBatchDocuments } from '@/lib/upload-batches/repository'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { findDocumentForSession, getAccessibleDocument } from './access'
import { canWriteDocument } from './can-write'
import type {
  RevisionQuestion,
  RevisionQuestionAnswer,
  RevisionQuestionAnswerInput,
  RevisionQuestionPair,
  RevisionQuestionSeries,
} from './document-wire'
import { hasPassedScreening, type DocumentReader } from './document-reader'
import { storedFilingChoice, type FilingChoice } from './filing-choice'
import type { RevisionLinks } from './revision-links'
import { loadShownRevisionLinks } from './shown-revision-links'
import { personFactsOf } from './person-facts'
import { readCollectionDocuments } from './revision-link-names'
import { collectionRevisions, type CollectionRevisions, type OpenPair, type SheetStates } from './revision-series-links'
import { finishChosenRevision, setRevisionLink } from './revision-service'

export const REVISION_QUESTION_MAX_SHEETS = 40

export const CHOICE_OUTLIVES_ITS_JOB_MS = 60 * 60_000


const askable = (doc: Document): boolean => hasPassedScreening(doc) && doc.lifecycle === 'active' && doc.scope !== 'session'

async function askableOlder(session: AuthorizedSession, doc: Document, olderId: string): Promise<Document | null> {
  const [older, writes] = await Promise.all([linkableBeside(session, doc, olderId), canWriteDocument(session, doc.id)])
  return writes ? older : null
}

async function linkableBeside(session: AuthorizedSession, doc: Document, otherId: string): Promise<Document | null> {
  const other = await findDocumentForSession(session, otherId)
  if (!other || !askable(other) || other.collectionName !== doc.collectionName) return null
  return (await canWriteDocument(session, other.id)) ? other : null
}

const choiceFailed = (doc: Document, choice: FilingChoice): boolean =>
  choice.revisionLinkFailed === true || Date.now() - new Date(choice.chosenAt ?? doc.createdAt).getTime() > CHOICE_OUTLIVES_ITS_JOB_MS

async function chosenAtUpload(
  session: AuthorizedSession,
  doc: Document,
  olderId: string,
  reader: DocumentReader,
): Promise<RevisionQuestion | null> {
  const older = await askableOlder(session, doc, olderId)
  if (!older) return null
  const own = (await loadShownRevisionLinks(session, [doc], reader)).get(doc.id)
  if (own?.supersedes.some((ref) => ref.id === older.id)) {
    await finishChosenRevision(session.organizationId, doc, older)
    return null
  }
  return {
    older: { id: older.id, filename: older.filename },
    basis: 'upload',
    reason: 'Beim Hochladen als neue Fassung gewählt, aber noch nicht verknüpft.',
    doubts: [],
    reversible: false,
    series: [],
    sheets: [{ newerId: doc.id, olderId: older.id }],
  }
}

const touches = (pair: RevisionQuestionPair, documentId: string): boolean => pair.newerId === documentId || pair.olderId === documentId

const pairIds = (pairs: readonly RevisionQuestionPair[]): string[] => [...new Set(pairs.flatMap((pair) => [pair.newerId, pair.olderId]))]

const bare = ({ newerId, olderId }: OpenPair): RevisionQuestionPair => ({ newerId, olderId })

class Linkable {
  private readonly known = new Map<string, Promise<Document | null>>()

  constructor(
    private readonly session: AuthorizedSession,
    private readonly doc: Document,
  ) {
    this.known.set(doc.id, Promise.resolve(doc))
  }

  one(id: string): Promise<Document | null> {
    const known = this.known.get(id) ?? linkableBeside(this.session, this.doc, id)
    this.known.set(id, known)
    return known
  }

  async pairs(pairs: readonly OpenPair[]): Promise<OpenPair[]> {
    const held = await Promise.all(pairs.map(async (pair) => (await this.one(pair.newerId)) !== null && (await this.one(pair.olderId)) !== null))
    return pairs.filter((_, at) => held[at])
  }
}

/** The pairs of the other sheets that came in the same upload and replace sheets of the same earlier one. */
async function pairsOfTheUpload(
  session: AuthorizedSession,
  own: OpenPair,
  sheet: SheetStates,
  revisions: CollectionRevisions,
  linkable: Linkable,
): Promise<OpenPair[]> {
  const [newer, older] = await Promise.all([linkable.one(own.newerId), linkable.one(own.olderId)])
  const open = revisions.sheets.filter((other) => other !== sheet).flatMap((other) => other.open)
  if (!newer?.uploadBatchId || !older?.uploadBatchId || open.length === 0) return []
  const reader = await shelfReaderFor(session, newer)
  const idsOf = async (batchId: string) => new Set((await listBatchDocuments(session.organizationId, batchId, reader)).map(({ id }) => id))
  const newers = await idsOf(newer.uploadBatchId)
  const olders = older.uploadBatchId === newer.uploadBatchId ? newers : await idsOf(older.uploadBatchId)
  return linkable.pairs(open.filter((pair) => newers.has(pair.newerId) && olders.has(pair.olderId)).slice(0, REVISION_QUESTION_MAX_SHEETS))
}

async function seriesOf(
  session: AuthorizedSession,
  pairs: readonly OpenPair[],
  revisions: CollectionRevisions,
  linkable: Linkable,
): Promise<RevisionQuestionSeries[]> {
  const sheets = [...new Set(pairs.flatMap((pair) => revisions.sheetOf(pair.newerId) ?? []))]
  const series = await Promise.all(
    sheets.map(async ({ newestFirst: ids }) => {
      const seen = (await Promise.all(ids.map(async (id) => (await linkable.one(id)) ?? findDocumentForSession(session, id)))).filter(
        (state): state is Document => state !== null,
      )
      const [newest] = seen
      if (!newest) return []
      const facts = revisions.factsOf(newest.id)
      return [
        {
          number: facts?.documentNumber ?? null,
          title: facts?.title ?? null,
          count: seen.length,
          newest: { id: newest.id, filename: newest.filename, index: revisions.indexOf(newest.id) },
        },
      ]
    }),
  )
  return series.flat()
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
  const documents = await readCollectionDocuments(doc.collectionName)
  if (!documents || !(await canWriteDocument(session, doc.id))) return null
  const revisions = collectionRevisions(documents)
  const linkable = new Linkable(session, doc)
  return (await sheetQuestion(session, doc, revisions, linkable)) ?? doubtedQuestion(doc, revisions, linkable)
}

async function sheetQuestion(
  session: AuthorizedSession,
  doc: Document,
  revisions: CollectionRevisions,
  linkable: Linkable,
): Promise<RevisionQuestion | null> {
  const sheet = revisions.sheetOf(doc.id)
  const open = sheet ? await linkable.pairs(sheet.open) : []
  const own = open.find((pair) => pair.newerId === doc.id) ?? open.find((pair) => touches(pair, doc.id)) ?? open.at(0)
  const older = own ? await linkable.one(own.olderId) : null
  if (!sheet || !own || !older) return null
  const others = await pairsOfTheUpload(session, own, sheet, revisions, linkable)
  const pairs = [own, ...open.filter((pair) => pair !== own), ...others].slice(0, REVISION_QUESTION_MAX_SHEETS)
  return {
    older: { id: older.id, filename: older.filename },
    basis: own.basis,
    reason: own.reason,
    doubts: [],
    reversible: false,
    series: await seriesOf(session, pairs, revisions, linkable),
    sheets: pairs.map(bare),
  }
}

async function doubtedQuestion(doc: Document, revisions: CollectionRevisions, linkable: Linkable): Promise<RevisionQuestion | null> {
  const [pair] = await linkable.pairs(revisions.doubtedOf(doc.id))
  const older = pair ? await linkable.one(pair.olderId) : null
  const newer = pair ? await linkable.one(pair.newerId) : null
  if (!pair || !older || !newer) return null
  return {
    older: { id: older.id, filename: older.filename },
    basis: pair.basis,
    reason: pair.reason,
    doubts: [...pair.doubts],
    reversible: personFactsOf(newer).supersededBy === null,
    series: [
      {
        number: revisions.factsOf(newer.id)?.documentNumber ?? null,
        title: revisions.factsOf(newer.id)?.title ?? null,
        count: 2,
        newest: { id: newer.id, filename: newer.filename, index: revisions.indexOf(newer.id) },
      },
    ],
    sheets: [bare(pair)],
  }
}

/** A no speaks of the sheet the person is looking at; the other sheets of the upload are asked about next. */
async function pairsAnswered(doc: Document, question: RevisionQuestion, answer: RevisionQuestionAnswerInput['answer']): Promise<RevisionQuestionPair[]> {
  if (answer === 'yes') return question.sheets
  if (answer === 'reversed') return question.sheets.map(({ newerId, olderId }) => ({ newerId: olderId, olderId: newerId }))
  const documents = question.sheets.length > 1 ? await readCollectionDocuments(doc.collectionName) : null
  const sheet = documents ? collectionRevisions(documents).sheetOf(doc.id) : null
  return sheet ? question.sheets.filter((pair) => sheet.newestFirst.includes(pair.newerId)) : question.sheets.slice(0, 1)
}

export async function answerRevisionQuestion(
  session: AuthorizedSession,
  documentId: string,
  input: RevisionQuestionAnswerInput,
  request: Request,
): Promise<RevisionQuestionAnswer> {
  const doc = await getAccessibleDocument(session, documentId, 'write')
  const question = await revisionQuestionOf(session, documentId)
  if (!question) return { answer: input.answer, answered: [], skipped: [], revisions: [] }
  if (question.older.id !== input.older) {
    throw new ConflictError('The question names another earlier revision now', { reason: 'question_changed', older: question.older.id })
  }
  if (input.answer === 'reversed' && !question.reversible) {
    throw new ConflictError('The other way round is not open here', { reason: 'not_reversible' })
  }
  const linked = input.answer !== 'no'
  const [own, ...rest] = await pairsAnswered(doc, question, input.answer)
  const revisions = new Map<string, RevisionLinks | null>()
  const settle = async (pair: RevisionQuestionPair): Promise<void> => {
    const { revision, id, older } = await setRevisionLink(session, pair.newerId, pair.olderId, linked, request, 'plan')
    revisions.set(id, revision).set(older.id, older.revision)
  }
  await settle(own)
  const answered = [own]
  const skipped: RevisionQuestionAnswer['skipped'] = []
  for (const pair of rest) {
    try {
      await settle(pair)
      answered.push(pair)
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      skipped.push({ ...pair, reason: error.code })
    }
  }
  if (answered.length > 1) await readAgain(session, doc, answered, revisions)
  return { answer: input.answer, answered, skipped, revisions: [...revisions].map(([id, revision]) => ({ id, revision })) }
}

/** The first links of a chain were read before the last one was made. */
async function readAgain(
  session: AuthorizedSession,
  doc: Document,
  answered: readonly RevisionQuestionPair[],
  revisions: Map<string, RevisionLinks | null>,
): Promise<void> {
  const documents = (await Promise.all(pairIds(answered).map((id) => findDocumentForSession(session, id)))).filter(
    (row): row is Document => row !== null,
  )
  const facts = await loadShownRevisionLinks(session, documents, await shelfReaderFor(session, doc))
  for (const { id } of documents) revisions.set(id, facts.get(id) ?? null)
}
