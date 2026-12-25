import 'server-only'
import { AGENT_KIND } from '@/lib/agent-kind'
import { AGENT } from '@/lib/annotations/annotation-access'
import { announce } from '@/lib/annotations/annotation-events'
import {
  AnnotationLimitReachedError,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  type AnnotationRecord,
} from '@/lib/annotations/repository'
import { carryOnArrival, type Arrival, type ComparedPage } from '@/lib/annotations/carry-on-arrival'
import { tellNewRevision } from '@/lib/documents/revision-told'
import type { RevisionFound } from './changes-queue'
import { isOpenItem } from '@/lib/annotations/types'
import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { SCREENED_ONLY, versionBytesPassedScreening } from '@/lib/documents/document-reader'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { storedFileOf } from '@/lib/documents/stored-copy'
import { findDocumentVersion, findPreviousVersion, findPublishedVersion } from '@/lib/documents/version-repository'
import type { JobAttempt, RevisionChangesPayload } from '@/lib/jobs-queue/types'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { personLocale } from '@/lib/user-preferences/person-locale'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import type { Translator } from '@/i18n/translate'
import { asItemChange, changeItemOf, changeTitle } from './change-items'
import {
  dropInterrupted,
  keepInterrupted,
  listPairComparisons,
  releasePickedPages,
  saveComparison,
  writtenFindings,
  type ComparisonOutcome,
  type ComparisonPair,
} from './comparisons-repository'
import {
  askedMarkOf,
  revisionChangesOf,
  type EngineChange,
  type EnginePage,
  type PickedPage,
} from './revision-changes-backend'
import { saveChanges, type ChangeValues } from './revision-changes-repository'

const PDF = 'application/pdf'

export type ChangesOutcome =
  | { status: 'skipped'; reason: string }
  | { status: 'compared'; pages: number; failed: number; written: number }

const skipped = (reason: string): ChangesOutcome => {
  console.debug(`[revision-changes] skipped: ${reason}`)
  return { status: 'skipped', reason }
}

const isPdf = (document: Document, version: DocumentVersion): boolean => (version.contentType ?? document.contentType) === PDF

const failedOutcome = (reason: string, olderPage: number | null = null): ComparisonOutcome => ({
  state: 'failed',
  reasons: [{ reason, side: null, count: null }],
  olderPage,
  declared: null,
  answers: [],
  alignedBy: null,
  matrix: null,
  anchors: null,
  grid: [],
  maxDeviationMm: null,
  detectsFromMm: null,
  scale: null,
  titleBlockExcluded: false,
  notCompared: [],
  differences: 0,
  leftOut: 0,
})

const ENGINE_REASONS: Record<string, string> = { redrawn: 'too_different' }

export function outcomeOf(page: EnginePage): ComparisonOutcome {
  const alignment = page.state === 'aligned' ? page.alignment : null
  if (!alignment) {
    const reasons = page.reasons.map((reason) => ({ ...reason, reason: ENGINE_REASONS[reason.reason] ?? reason.reason }))
    return { ...failedOutcome('few_shared', page.older_page), reasons }
  }
  return {
    state: 'aligned',
    reasons: [],
    olderPage: page.older_page,
    declared: page.declared,
    answers: page.answers.map((answer) => ({ annotationId: answer.id, state: answer.state, placed: answer.placed })),
    alignedBy: alignment.by,
    matrix: alignment.matrix,
    anchors: alignment.anchors,
    grid: alignment.grid,
    maxDeviationMm: alignment.max_deviation_mm,
    detectsFromMm: alignment.detects_from_mm,
    scale: alignment.scale,
    titleBlockExcluded: alignment.title_block_excluded,
    notCompared: alignment.not_compared,
    differences: page.changes.length + page.more,
    leftOut: page.more,
  }
}

export function changeValuesOf(found: EngineChange, words: string): ChangeValues {
  return {
    foundAt: found.found_at,
    newerBox: found.newer_box,
    olderBox: found.older_box,
    kind: found.kind,
    figures: found.figures,
    guard: found.guard,
    area: found.area,
    words,
    wordsBy: 'rule',
    move: found.move,
    inkBefore: found.ink_before,
  }
}

export function foundIn(pages: readonly EnginePage[]): RevisionFound | null {
  const aligned = pages.filter((page) => page.state === 'aligned')
  if (aligned.length === 0) return null
  return {
    changes: aligned.reduce((sum, page) => sum + page.changes.length + page.more, 0),
    guarded: aligned.reduce((sum, page) => sum + page.changes.filter((found) => found.guard === 'fire_rating').length, 0),
  }
}

async function tellAfter(organizationId: string, payload: RevisionChangesPayload, found: RevisionFound | null): Promise<void> {
  if (!payload.tell || payload.pages) return
  await tellNewRevision(organizationId, payload.documentId, payload.olderDocumentId, payload.tell, found).catch((error: unknown) => {
    console.warn(`[revision-changes] could not tell about ${payload.documentId}; the fallback row tells without numbers:`, error)
  })
}

async function settle(
  session: AuthorizedSession,
  payload: RevisionChangesPayload,
  arrival: Arrival,
  pages: readonly EnginePage[] | null,
  compared: ComparedPage[] | null
): Promise<void> {
  await tellAfter(session.organizationId, payload, pages ? foundIn(pages) : null)
  if (!payload.pages) await carryOnArrival(session, arrival, compared)
}

/** The open items that asked the older revision for something: the new revision answers them, it does not list them again. */
export function askedOf(marks: readonly AnnotationRecord[], newerVersionId: string | null): AnnotationRecord[] {
  return marks.filter(
    (mark) => isOpenItem(mark) && (newerVersionId === null || (mark.versionId ?? null) !== newerVersionId)
  )
}

interface Revisions {
  newer: Document
  older: Document
  newerVersion: DocumentVersion
  olderVersion: DocumentVersion | null
  number: number | null
  olderNumber: number | null
  earlierDocumentIds: string[]
}

async function earlierSheets(session: AuthorizedSession, newer: Document, older: Document): Promise<string[]> {
  const links = await loadRevisionLinks(session, [newer], await shelfReaderFor(session, newer)).catch(() => null)
  const facts = links?.get(newer.id)
  const ids = [older.id, ...(facts?.history ?? []).map((entry) => entry.id), ...(facts?.supersedes ?? []).map((ref) => ref.id)]
  return [...new Set(ids)].filter((id) => id !== newer.id)
}

async function revisionsOf(session: AuthorizedSession, payload: RevisionChangesPayload): Promise<Revisions | string> {
  const { organizationId } = session
  const sameDocument = payload.documentId === payload.olderDocumentId
  const [newer, older] = await Promise.all([
    findDocumentInOrg(payload.documentId, organizationId, SCREENED_ONLY),
    sameDocument ? null : findDocumentInOrg(payload.olderDocumentId, organizationId, SCREENED_ONLY),
  ])
  const olderDocument = sameDocument ? newer : older
  if (!newer || !olderDocument) return 'a document is gone or held'
  const newerVersion = payload.versionId
    ? await findDocumentVersion(payload.versionId, newer.id, organizationId)
    : await findPublishedVersion(newer.id, organizationId)
  if (!newerVersion) return 'the new revision has no stored version'
  const olderVersion = payload.olderVersionId
    ? await findDocumentVersion(payload.olderVersionId, olderDocument.id, organizationId)
    : sameDocument
      ? await findPreviousVersion(newer.id, organizationId, newerVersion.versionNumber)
      : await findPublishedVersion(olderDocument.id, organizationId)
  if (sameDocument) {
    return {
      newer,
      older: olderDocument,
      newerVersion,
      olderVersion,
      number: newerVersion.versionNumber,
      olderNumber: olderVersion?.versionNumber ?? null,
      earlierDocumentIds: [],
    }
  }
  const earlierDocumentIds = await earlierSheets(session, newer, olderDocument)
  return {
    newer,
    older: olderDocument,
    newerVersion,
    olderVersion,
    number: earlierDocumentIds.length + 1,
    olderNumber: earlierDocumentIds.length,
    earlierDocumentIds,
  }
}

const pairOf = (organizationId: string, { newer, older, newerVersion, olderVersion }: Revisions): ComparisonPair => ({
  organizationId,
  documentId: newer.id,
  versionId: newerVersion.id,
  olderDocumentId: older.id,
  olderVersionId: olderVersion?.id ?? null,
})

const arrivalOf = ({ newer, older, newerVersion, olderVersion }: Revisions): Arrival => ({
  newer,
  older,
  newerVersionId: newerVersion.id,
  olderVersionId: olderVersion?.id ?? null,
})

const tellEnded = (session: AuthorizedSession, documentId: string, created: string[] = []): void =>
  announce(session, documentId, created, 'created', AGENT)

async function pickedPages(pair: ComparisonPair): Promise<PickedPage[]> {
  const rows = await listPairComparisons(pair)
  return rows.flatMap((row) => (row.points ? [{ page: row.page, older: row.points.older, newer: row.points.newer }] : []))
}

interface Wording {
  t: Translator
  locale: string
}

async function writeItems(
  session: AuthorizedSession,
  revisions: Revisions,
  comparisonId: string,
  page: EnginePage,
  { t, locale }: Wording
): Promise<string[]> {
  if (page.state !== 'aligned' || page.changes.length === 0) return []
  const written = await writtenFindings(session.organizationId, comparisonId)
  const context = { t, locale, revision: revisions.number, olderRevision: revisions.olderNumber, comparisonId }
  const marks = page.changes.flatMap((found) =>
    written.has(found.found_at) ? [] : [changeItemOf(asItemChange(found, page.newer_page), found.found_at, context)]
  )
  if (marks.length === 0) return []
  const rows = await insertDocumentAnnotations({
    organizationId: session.organizationId,
    documentId: revisions.newer.id,
    versionId: revisions.newerVersion.id,
    authorKind: AGENT_KIND,
    createdBy: session.userId,
    marks,
  })
  return rows.map((row) => row.id)
}

async function keepPage(
  session: AuthorizedSession,
  revisions: Revisions,
  pair: ComparisonPair,
  page: EnginePage,
  wording: Wording
): Promise<{ failed: boolean; created: string[]; compared: ComparedPage }> {
  const row = await saveComparison(pair, page.newer_page, revisions.number, outcomeOf(page))
  const compared = { page: row.page, olderPage: row.olderPage, state: row.state, answers: row.answers }
  const aligned = row.state === 'aligned'
  const changes = aligned ? page.changes : []
  const words = (found: EngineChange) => changeTitle(wording.t, asItemChange(found, page.newer_page), wording.locale)
  await saveChanges(session.organizationId, row.id, changes.map((found) => changeValuesOf(found, words(found))))
  if (!aligned) return { failed: true, created: [], compared }
  try {
    return { failed: false, created: await writeItems(session, revisions, row.id, page, wording), compared }
  } catch (error) {
    if (!(error instanceof AnnotationLimitReachedError)) throw error
    console.warn(`[revision-changes] ${revisions.newer.id} holds as many items as a sheet may; page ${page.newer_page} adds none`)
    return { failed: false, created: [], compared }
  }
}

/** Lay the new Fassung on the one it replaces, sheet pair by sheet pair, and keep every change once (ADR-0218). */
export async function compareRevisions(organizationId: string, payload: RevisionChangesPayload): Promise<ChangesOutcome> {
  const session = await resolvePinnedRequesterSessionStrict({ ...payload.actor, organizationId })
  if (!session) return skipped('the person is no longer a member')
  const revisions = await revisionsOf(session, payload)
  if (typeof revisions === 'string') return skipped(revisions)
  const { newer, older, newerVersion, olderVersion } = revisions
  const pair = pairOf(organizationId, revisions)
  const arrival = arrivalOf(revisions)
  if (!olderVersion) {
    await saveComparison(pair, 1, revisions.number, failedOutcome('older_missing'))
    await settle(session, payload, arrival, null, null)
    tellEnded(session, newer.id)
    return { status: 'compared', pages: 1, failed: 1, written: 0 }
  }
  if (!isPdf(newer, newerVersion) || !isPdf(older, olderVersion)) {
    await saveComparison(pair, 1, revisions.number, failedOutcome('not_a_drawing'))
    await settle(session, payload, arrival, null, null)
    tellEnded(session, newer.id)
    return { status: 'compared', pages: 1, failed: 1, written: 0 }
  }
  if (!versionBytesPassedScreening(newer, newerVersion) || !versionBytesPassedScreening(older, olderVersion)) {
    return skipped('a revision is held')
  }

  const asked = askedOf(await listDocumentAnnotations(organizationId, older.id), newer.id === older.id ? newerVersion.id : null)
  const [olderFile, newerFile] = await Promise.all([storedFileOf(olderVersion, 'older.pdf'), storedFileOf(newerVersion, 'newer.pdf')])
  const result = await revisionChangesOf({
    organizationId,
    older: olderFile,
    newer: newerFile,
    marks: asked.map(askedMarkOf),
    picked: await pickedPages(pair),
  })
  if (result.unreadable) {
    await saveComparison(pair, 1, revisions.number, failedOutcome('unreadable'))
    await settle(session, payload, arrival, null, null)
    tellEnded(session, newer.id)
    return { status: 'compared', pages: 1, failed: 1, written: 0 }
  }

  const only = payload.pages ? new Set(payload.pages) : null
  const compared = only ? result.pages.filter((page) => only.has(page.newer_page)) : result.pages
  const came = only ? [] : result.came
  const locale = await personLocale(session)
  const wording = { t: translatorFor(filesCopy, locale), locale }
  const created: string[] = []
  const pages: ComparedPage[] = []
  let failed = came.length
  for (const page of compared) {
    const kept = await keepPage(session, revisions, pair, page, wording)
    if (kept.failed) failed += 1
    created.push(...kept.created)
    pages.push(kept.compared)
  }
  for (const sheet of came) await saveComparison(pair, sheet.page, revisions.number, failedOutcome('page_missing'))
  await settle(session, payload, arrival, compared, pages)
  if (!only) await dropInterrupted(pair)
  tellEnded(session, newer.id, created)
  return { status: 'compared', pages: compared.length + came.length, failed, written: created.length }
}

async function keepGivenUp(organizationId: string, payload: RevisionChangesPayload): Promise<void> {
  const session = await resolvePinnedRequesterSessionStrict({ ...payload.actor, organizationId })
  const revisions = session && (await revisionsOf(session, payload))
  if (!session || !revisions || typeof revisions === 'string') return
  await keepInterrupted(pairOf(organizationId, revisions), revisions.number)
  tellEnded(session, revisions.newer.id)
  await settle(session, payload, arrivalOf(revisions), null, null)
}

export async function runRevisionChanges(organizationId: string, payload: RevisionChangesPayload, attempt: JobAttempt): Promise<void> {
  try {
    await compareRevisions(organizationId, payload)
  } catch (error) {
    if (!attempt.last) throw error
    console.error(`[revision-changes] gave up on ${payload.documentId} against ${payload.olderDocumentId}:`, error)
    if (!payload.pages) {
      await keepGivenUp(organizationId, payload).catch((cause: unknown) => {
        console.error(`[revision-changes] could not keep that ${payload.documentId} was given up on:`, cause)
      })
    }
  }
  if (!payload.pages) return
  const { documentId, versionId, olderDocumentId, olderVersionId } = payload
  await releasePickedPages({ organizationId, documentId, versionId, olderDocumentId, olderVersionId }, payload.pages)
}
