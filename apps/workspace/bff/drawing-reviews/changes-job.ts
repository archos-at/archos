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
import { sheetNumberFloor } from '@/lib/annotations/sheet-number-floor'
import { isOpenItem } from '@/lib/annotations/types'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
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
import { changeItemOf } from './change-items'
import {
  listPairComparisons,
  releasePickedPages,
  saveComparison,
  writtenFindings,
  type ComparisonOutcome,
  type ComparisonPair,
} from './comparisons-repository'
import { askedMarkOf, revisionItemsOf, type BackendPage, type PickedPage } from './revision-items-backend'

const PDF = 'application/pdf'

export type ChangesOutcome =
  | { status: 'skipped'; reason: string }
  | { status: 'compared'; pages: number; failed: number; written: number }

const skipped = (reason: string): ChangesOutcome => {
  console.debug(`[revision-changes] skipped: ${reason}`)
  return { status: 'skipped', reason }
}

const isPdf = (document: Document, version: DocumentVersion): boolean => (version.contentType ?? document.contentType) === PDF

const failedOutcome = (reason: string): ComparisonOutcome => ({
  state: 'failed',
  reasons: [{ reason, side: null, count: null }],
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

export function outcomeOf(page: BackendPage): ComparisonOutcome {
  const alignment = page.state === 'aligned' ? page.alignment : null
  if (!alignment) return { ...failedOutcome('few_shared'), reasons: page.reasons }
  return {
    state: 'aligned',
    reasons: [],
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
    differences: page.differences,
    leftOut: page.more,
  }
}

/** The open items that asked the older revision for something: the new revision answers them, it does not list them again. */
export function askedOf(marks: readonly AnnotationRecord[], newerVersionId: string | null): AnnotationRecord[] {
  return marks.filter(
    (mark) => isOpenItem(mark) && mark.kind !== 'change' && (newerVersionId === null || (mark.versionId ?? null) !== newerVersionId)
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

async function pickedPages(pair: ComparisonPair): Promise<PickedPage[]> {
  const rows = await listPairComparisons(pair)
  return rows.flatMap((row) => (row.points ? [{ page: row.page, older: row.points.older, newer: row.points.newer }] : []))
}

async function writeItems(
  session: AuthorizedSession,
  revisions: Revisions,
  comparisonId: string,
  page: BackendPage
): Promise<string[]> {
  if (page.state !== 'aligned' || page.changes.length === 0) return []
  const written = await writtenFindings(session.organizationId, comparisonId)
  const locale = await personLocale(session)
  const t = translatorFor(filesCopy, locale)
  const marks = page.changes.flatMap((found, foundAt) =>
    written.has(foundAt)
      ? []
      : [changeItemOf(found, foundAt, { t, locale, revision: revisions.number, olderRevision: revisions.olderNumber, comparisonId })]
  )
  if (marks.length === 0) return []
  const rows = await insertDocumentAnnotations({
    organizationId: session.organizationId,
    documentId: revisions.newer.id,
    versionId: revisions.newerVersion.id,
    authorKind: AGENT_KIND,
    createdBy: session.userId,
    marks,
    numberFloor: await sheetNumberFloor(session.organizationId, revisions.earlierDocumentIds),
  })
  return rows.map((row) => row.id)
}

/** Lay the new revision on the one it replaces, page by page, and write what nobody asked for as items (ADR-0215). */
export async function compareRevisions(organizationId: string, payload: RevisionChangesPayload): Promise<ChangesOutcome> {
  const session = await resolvePinnedRequesterSession({ ...payload.actor, organizationId })
  if (!session) return skipped('the person is no longer a member')
  const revisions = await revisionsOf(session, payload)
  if (typeof revisions === 'string') return skipped(revisions)
  const { newer, older, newerVersion, olderVersion } = revisions
  const pair: ComparisonPair = {
    organizationId,
    documentId: newer.id,
    versionId: newerVersion.id,
    olderDocumentId: older.id,
    olderVersionId: olderVersion?.id ?? null,
  }
  if (!olderVersion) {
    await saveComparison(pair, 1, revisions.number, failedOutcome('older_missing'))
    return { status: 'compared', pages: 1, failed: 1, written: 0 }
  }
  if (!isPdf(newer, newerVersion) || !isPdf(older, olderVersion)) {
    await saveComparison(pair, 1, revisions.number, failedOutcome('not_a_drawing'))
    return { status: 'compared', pages: 1, failed: 1, written: 0 }
  }
  if (!versionBytesPassedScreening(newer, newerVersion) || !versionBytesPassedScreening(older, olderVersion)) {
    return skipped('a revision is held')
  }

  const asked = askedOf(await listDocumentAnnotations(organizationId, older.id), newer.id === older.id ? newerVersion.id : null)
  const [olderFile, newerFile] = await Promise.all([storedFileOf(olderVersion, 'older.pdf'), storedFileOf(newerVersion, 'newer.pdf')])
  const pages = await revisionItemsOf({
    organizationId,
    older: olderFile,
    newer: newerFile,
    marks: asked.map(askedMarkOf),
    picked: await pickedPages(pair),
  })

  const only = payload.pages ? new Set(payload.pages) : null
  const compared = only ? pages.filter((page) => only.has(page.page)) : pages
  const created: string[] = []
  let failed = 0
  for (const page of compared) {
    const row = await saveComparison(pair, page.page, revisions.number, outcomeOf(page))
    if (row.state !== 'aligned') {
      failed += 1
      continue
    }
    try {
      created.push(...(await writeItems(session, revisions, row.id, page)))
    } catch (error) {
      if (!(error instanceof AnnotationLimitReachedError)) throw error
      console.warn(`[revision-changes] ${newer.id} holds as many items as a sheet may; page ${page.page} adds none`)
    }
  }
  if (created.length > 0) announce(session, newer.id, created, 'created', AGENT)
  return { status: 'compared', pages: compared.length, failed, written: created.length }
}

export async function runRevisionChanges(organizationId: string, payload: RevisionChangesPayload, attempt: JobAttempt): Promise<void> {
  try {
    await compareRevisions(organizationId, payload)
  } catch (error) {
    if (!attempt.last) throw error
    console.error(`[revision-changes] gave up on ${payload.documentId} against ${payload.olderDocumentId}:`, error)
  }
  if (!payload.pages) return
  const { documentId, versionId, olderDocumentId, olderVersionId } = payload
  await releasePickedPages({ organizationId, documentId, versionId, olderDocumentId, olderVersionId }, payload.pages)
}
