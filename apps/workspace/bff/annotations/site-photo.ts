import 'server-only'
import { currentActingSession } from '@/lib/agent-api/acting-session'
import { BadRequestError, ConflictError, NotFoundError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { restrictedCollectionBase } from '@/lib/authz/folder-access-rule'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import { collectionFileRef, type CollectionFileRef } from '@/lib/documents/collection-file-ref'
import { documentDisplayName } from '@/lib/documents/display-name'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import type { DocumentMetadata } from '@/lib/documents/reconcile-status/reading-metadata'
import { projectShelf } from '@/lib/documents/shelf'
import { postToBackend, refusalFor } from '@/lib/documents/revision-compare-service'
import { READING_KEY } from '@/lib/files/state-mapping'
import { listProjectAnnotationPage, type ProjectAnnotationRecord } from './project-repository'
import { MAX_PROJECT_MARKS_PAGE } from './project-types'
import { calendarDayIn, formatCalendarDay, OFFICE_TIME_ZONE } from '@/lib/format'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { personLocale } from '@/lib/user-preferences/person-locale'
import { PERSON, requireWritableDocument, type AnnotationActor } from './annotation-access'
import { viewOf } from './annotation-views'
import { announce } from './annotation-events'
import { replyToAnnotation } from './annotation-replies'
import { updateAnnotation } from './service'
import {
  dismissMarkSitePhoto,
  listPhotoMarks,
  photoTakenAt,
  storeSitePhotoVerdicts,
  type PlanVisibility,
} from './site-photo-repository'
import { visibility } from './site-photo-evidence'
import { isSitePhoto } from './site-photo-subject'
import {
  backendSitePhotoSchema,
  MAX_SITE_PHOTO_MARKS,
  type BackendSitePhoto,
  type SitePhotoCheck,
  type SitePhotoDecision,
  type SitePhotoMark,
  type SitePhotoOutcome,
  type SitePhotoVerdict,
} from './site-photo-wire'
import type { SitePhotoCheckerKind } from './site-photo-verdicts'
import type { AnnotationKind, AnnotationStatus, AnnotationView } from './types'

const checkUrl = (backendUrl: string): string => `${backendUrl}/v1/site-photo-check`

const share = (value: number | null): number => Math.min(Math.max(Number.isFinite(value) ? (value ?? 0) : 0, 0), 1)

const outsideRestricted = (doc: Pick<Document, 'collectionName'>): boolean =>
  restrictedCollectionBase(doc.collectionName.toLowerCase()) === null

const stored = (ref: CollectionFileRef) => ({
  collection: ref.collectionName,
  file_name: ref.filename,
  document_id: ref.documentId,
})

async function loadPhoto(session: AuthorizedSession, photoId: string, intent: 'read' | 'write'): Promise<Document & { projectId: string }> {
  const doc = await getAccessibleDocument(session, photoId, intent)
  if (!hasPassedScreening(doc)) throw new NotFoundError()
  if (!doc.projectId || doc.scope !== 'project') {
    throw new BadRequestError('Only a photo filed in a project is checked against its marks', { reason: 'not_in_project' })
  }
  if (!isSitePhoto(doc)) throw new BadRequestError('Only a photo is checked against the marks', { reason: 'not_a_photo' })
  return { ...doc, projectId: doc.projectId }
}

interface Candidate {
  record: ProjectAnnotationRecord
  ref: CollectionFileRef
}

async function openMarks(
  session: AuthorizedSession,
  photo: Document & { projectId: string },
  seen: PlanVisibility
): Promise<{ asked: Candidate[]; more: boolean }> {
  const page = await listProjectAnnotationPage(session.organizationId, [projectShelf(photo.projectId)], {
    ...seen,
    statuses: ['open'],
    order: 'due',
    cursor: null,
    limit: MAX_PROJECT_MARKS_PAGE,
  })
  const candidates = page.records.flatMap((record): Candidate[] => {
    const ref = record.document.id === photo.id || !outsideRestricted(record.document) ? null : collectionFileRef(record.document)
    return ref ? [{ record, ref }] : []
  })
  const asked = candidates.slice(0, MAX_SITE_PHOTO_MARKS)
  return { asked, more: candidates.length > asked.length || page.next !== null }
}

const markOut = ({ record, ref }: Candidate) => ({
  id: record.id,
  ...stored(ref),
  page: record.page,
  x: share(record.x),
  y: share(record.y),
  w: share(record.w),
  h: share(record.h),
  text: record.body,
})

async function askBackend(session: AuthorizedSession, photo: CollectionFileRef, asked: Candidate[]): Promise<BackendSitePhoto> {
  const response = await postToBackend(session, checkUrl(getBackendUrl()), { photo: stored(photo), marks: asked.map(markOut) })
  if (!response.ok) {
    console.warn('[site photo check] backend refused:', response.status)
    throw refusalFor(response.status)
  }
  const parsed = backendSitePhotoSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new UpstreamError('The photo check came back in a form that could not be read')
  return parsed.data
}

function outcomeOf(said: BackendSitePhoto): SitePhotoOutcome {
  if (said.photo_unread) return 'unreadable'
  if (said.decided) return 'checked'
  return said.marks.length > 0 ? 'partly' : 'failed'
}

interface MarkFacts {
  annotationId: string
  documentId: string
  documentName: string
  number: number
  kind: AnnotationKind
  body: string
  page: number
  status: AnnotationStatus
  verdict: SitePhotoVerdict
  dismissed: boolean
}

async function writableDocuments(session: AuthorizedSession, documentIds: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(documentIds)]
  const writable = await Promise.all(unique.map((id) => canWriteDocument(session, id)))
  return new Set(unique.filter((_, index) => writable[index]))
}

async function markViews(session: AuthorizedSession, facts: readonly MarkFacts[]): Promise<SitePhotoMark[]> {
  const writable = await writableDocuments(session, facts.map((fact) => fact.documentId))
  return facts.map(({ status, ...fact }) => {
    const canEdit = writable.has(fact.documentId)
    const open = status === 'open'
    const proposes = fact.verdict === 'fixed' && open && canEdit && !fact.dismissed
    return { ...fact, open, canEdit, proposal: proposes ? 'resolve' : null }
  })
}

const checkerOf = (by: 'upload' | undefined): SitePhotoCheckerKind =>
  by ?? (currentActingSession() === undefined ? 'person' : 'agent')

export async function checkSitePhoto(
  session: AuthorizedSession,
  photoId: string,
  { by }: { by?: 'upload' } = {}
): Promise<SitePhotoCheck> {
  const photo = await loadPhoto(session, photoId, 'write')
  const photoRef = collectionFileRef(photo)
  if (!photoRef) throw new NotFoundError()
  if (!outsideRestricted(photo)) {
    throw new UnprocessableError('A photo in a restricted folder is not checked by a model', { reason: 'restricted_folder' })
  }
  const seen = await visibility(session, photo.projectId)
  const { asked, more } = await openMarks(session, photo, seen)
  const base = { photoId: photo.id, more }
  if (asked.length === 0) return { ...base, outcome: 'checked', marks: [], asked: 0, leftOut: 0, checkedAt: null }

  const said = await askBackend(session, photoRef, asked)
  const outcome = outcomeOf(said)
  const verdicts = new Map(said.marks.map((mark) => [mark.id, mark.verdict]))
  const shown = asked.filter(({ record }) => verdicts.has(record.id))
  const notShown = outcome === 'checked' ? asked.filter(({ record }) => !verdicts.has(record.id)).map(({ record }) => record.id) : []
  const checkedAt =
    shown.length > 0 || notShown.length > 0
      ? await storeSitePhotoVerdicts({
          organizationId: session.organizationId,
          photoDocumentId: photo.id,
          shown: shown.map(({ record }) => ({ annotationId: record.id, verdict: verdicts.get(record.id) ?? 'unclear' })),
          notShown,
          checkedBy: session.userId,
          checkedByKind: checkerOf(by),
        })
      : null
  const rows = checkedAt ? await listPhotoMarks(session.organizationId, photo.id, seen) : []
  const dismissed = new Set(rows.filter((row) => row.dismissed).map((row) => row.annotationId))
  const marks = await markViews(
    session,
    shown.map(({ record }) => ({
      annotationId: record.id,
      documentId: record.documentId,
      documentName: documentDisplayName(record.document),
      number: record.number,
      kind: record.kind,
      body: record.body,
      page: record.page,
      status: record.status,
      verdict: verdicts.get(record.id) ?? 'unclear',
      dismissed: dismissed.has(record.id),
    }))
  )
  const leftOut = said.withheld.length + said.unread.length
  return { ...base, outcome, marks, asked: said.asked, leftOut, checkedAt: checkedAt ? checkedAt.toISOString() : null }
}

export async function readSitePhotoCheck(session: AuthorizedSession, photoId: string): Promise<SitePhotoCheck> {
  const photo = await loadPhoto(session, photoId, 'read')
  const seen = await visibility(session, photo.projectId)
  const rows = await listPhotoMarks(session.organizationId, photo.id, seen)
  const marks = await markViews(session, rows)
  const latest = rows[0]?.checkedAt ?? null
  return {
    photoId: photo.id,
    outcome: latest ? 'checked' : 'never',
    marks,
    asked: 0,
    more: false,
    leftOut: 0,
    checkedAt: latest ? latest.toISOString() : null,
  }
}

function capturedOf(metadata: unknown): string | null {
  return (metadata as { [READING_KEY]?: DocumentMetadata } | null)?.[READING_KEY]?.capture?.capturedAt ?? null
}

async function closingNote(session: AuthorizedSession, photo: Document): Promise<string> {
  const locale = await personLocale(session)
  const taken = photoTakenAt(capturedOf(photo.metadata), photo.createdAt)
  const date = formatCalendarDay(calendarDayIn(OFFICE_TIME_ZONE, taken), locale)
  return translatorFor(filesCopy, locale, 'sitePhoto')('closedNote', { name: documentDisplayName(photo), date })
}

export async function decideSitePhotoProposal(
  session: AuthorizedSession,
  photoId: string,
  annotationId: string,
  decision: SitePhotoDecision,
  actor: AnnotationActor = PERSON
): Promise<{ annotation: AnnotationView }> {
  const photo = await loadPhoto(session, photoId, 'read')
  const seen = await visibility(session, photo.projectId)
  const link = (await listPhotoMarks(session.organizationId, photo.id, seen)).find((row) => row.annotationId === annotationId)
  if (!link) throw new NotFoundError()
  if (link.verdict !== 'fixed') {
    throw new UnprocessableError('The photo does not show this mark fixed', { reason: 'not_fixed' })
  }
  if (decision === 'close') {
    if (link.status !== 'open') throw new ConflictError('The mark is no longer open')
    await updateAnnotation(session, link.documentId, annotationId, { status: 'resolved', expectedStatus: 'open' }, actor)
    const { annotation } = await replyToAnnotation(
      session,
      link.documentId,
      annotationId,
      { body: await closingNote(session, photo) },
      actor
    )
    return { annotation }
  }
  const plan = await requireWritableDocument(session, link.documentId)
  await dismissMarkSitePhoto(
    { organizationId: session.organizationId, annotationId, photoDocumentId: photo.id },
    session.userId
  )
  announce(session, link.documentId, [annotationId], 'updated', actor)
  return { annotation: await viewOf(session, plan, annotationId) }
}
