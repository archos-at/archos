import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentAnnotationReplyRow, AgentWakeRow } from '@/lib/db/schema/document-annotations'
import { modernizeDocumentScope, type Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import { documentDisplayName } from '@/lib/documents/display-name'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { assignInks } from '@/lib/person-inks/repository'
import type { PersonInks } from '@/lib/person-inks/wire'
import { replacingDocumentOf } from './carry'
import { carryUndoable } from './carry-wire'
import { findReview } from '@/lib/drawing-reviews/repository'
import {
  findDocumentAnnotation,
  listFindingSiblings,
  type AnnotationRecord,
  type CarryLink,
  type FindingSibling,
} from './repository'
import { latestWakesFor, agentWorkOf } from './agent-work'
import { wakeOfReply, wakeSpansFor, type WakeSpan } from './wake-attribution'
import {
  isOpenItem,
  type AnnotationReplyView,
  type AnnotationView,
  type CarryLinkView,
  type CarryTargetView,
  type FindingLinkView,
} from './types'
import { mayDeleteMark, deleteRefusalOf } from './annotation-access'
import { sitePhotosOfMarks } from './site-photo-evidence'
import type { MarkSitePhotoView } from './site-photo-verdicts'
import { messagePhotos } from '@/lib/annotation-photos/attach'
import type { AnnotationPhotoRow } from '@/lib/db/schema/annotation-photos'
import { viewpointSummaryOf } from './viewpoint-view'
import { passageOfRow } from './passage-wire'

type Names = ReadonlyMap<string, { name: string; ink?: number | null }>

export async function directoryNames(organizationId: string): Promise<Names> {
  return loadOrganizationDirectory(organizationId).catch(() => new Map())
}

/** The directory knows the office; a review's guests are named by the review. */
async function namesFor(organizationId: string, documentId: string, directory?: Names): Promise<Names> {
  const [known, review] = await Promise.all([
    directory ?? directoryNames(organizationId),
    findReview(organizationId, documentId).catch(() => null),
  ])
  const guests = (review?.people ?? []).filter((person) => person.external)
  if (guests.length === 0) return known
  const inks = await assignInks(
    organizationId,
    guests.map((person) => person.personId)
  ).catch(() => new Map<string, number>())
  return new Map([
    ...known,
    ...guests.map((person) => [person.personId, { name: person.name, ink: inks.get(person.personId) ?? null }] as const),
  ])
}

const nameOf = (names: Names, userId: string | null) => (userId ? (names.get(userId)?.name ?? null) : null)

function inksOf(names: Names, record: AnnotationRecord, wake: AgentWakeRow | undefined): PersonInks {
  const named = [
    record.createdBy,
    record.assigneeUserId,
    record.acceptedBy,
    record.closedBy,
    record.delegatedBy,
    record.doneBy,
    wake?.actorUserId,
    ...(record.notes ?? []).map((note) => note.personId),
    ...record.replies.map((reply) => reply.createdBy),
  ]
  const inks: PersonInks = {}
  for (const personId of named) {
    const ink = personId ? names.get(personId)?.ink : null
    if (personId && ink !== null && ink !== undefined) inks[personId] = ink
  }
  return inks
}

function toReplyView(
  reply: DocumentAnnotationReplyRow,
  names: Names,
  wakes: readonly WakeSpan[],
  photoRows: readonly AnnotationPhotoRow[] | undefined
): AnnotationReplyView {
  const photos = messagePhotos(photoRows, reply.id)
  return {
    id: reply.id,
    annotationId: reply.annotationId,
    authorKind: reply.authorKind,
    body: reply.body,
    createdBy: reply.createdBy,
    createdByName: nameOf(names, reply.createdBy),
    createdAt: reply.createdAt.toISOString(),
    addressesAgent: reply.addressesAgent,
    wokenBy: wakeOfReply(reply, wakes),
    mentions: reply.mentions,
    editedAt: reply.editedAt ? reply.editedAt.toISOString() : null,
    ...(photos.length > 0 ? { photos } : {}),
    ...(reply.importedBy
      ? { imported: { author: reply.sourceAuthor ?? null, date: reply.sourceDate ? reply.sourceDate.toISOString() : null } }
      : {}),
  }
}

export function toView(
  record: AnnotationRecord,
  doc: Document,
  viewer: Pick<AuthorizedSession, 'userId'>,
  writable: boolean,
  names: Names,
  wakes: readonly WakeSpan[] = [],
  work: ReadonlyMap<string, AgentWakeRow> = new Map(),
  linked: LinkedDocuments = NO_LINKS,
  carryWay: CarryWay | null = null
): AnnotationView {
  const wake = work.get(record.id)
  const photos = messagePhotos(record.photos, null)
  const own = writable && mayDeleteMark(record, viewer.userId)
  const deleteRefused = own ? deleteRefusalOf(record) : null
  return {
    id: record.id,
    documentId: record.documentId,
    projectId: doc.projectId,
    shelf: modernizeDocumentScope(doc.scope),
    number: record.number,
    page: record.page,
    shape: record.shape,
    x: record.x,
    y: record.y,
    w: record.w,
    h: record.h,
    points: record.points ?? null,
    reading: record.reading ?? null,
    kind: record.kind,
    title: record.title ?? null,
    body: record.body,
    mentions: record.mentions,
    basis: record.basis,
    sharedWith: record.sharedWith ?? [],
    doneBy: record.doneBy ?? null,
    doneByName: nameOf(names, record.doneBy ?? null),
    doneAt: record.doneAt ? record.doneAt.toISOString() : null,
    doneHow: record.doneHow ?? null,
    doneIn: record.doneIn ?? null,
    sentAt: record.sentAt ? record.sentAt.toISOString() : null,
    change: record.change ?? null,
    notedBy: (record.notes ?? []).map((note) => ({ personId: note.personId, name: nameOf(names, note.personId), notedAt: note.notedAt.toISOString() })),
    finding: record.finding ?? null,
    findingGroupId: record.findingGroupId ?? null,
    subject: record.findingSubject ?? null,
    setAside: record.setAsideReason ? { reason: record.setAsideReason, note: record.setAsideNote ?? null } : null,
    alsoIn: alsoInOf(record, linked),
    authorKind: record.authorKind,
    status: record.status,
    assigneeUserId: record.assigneeUserId,
    assigneeName: nameOf(names, record.assigneeUserId),
    dueOn: record.dueOn,
    revisionNumber: record.revisionNumber,
    onCurrentRevision: (record.versionId ?? null) === (doc.publishedVersionId ?? null),
    createdBy: record.createdBy,
    createdByName: nameOf(names, record.createdBy),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    acceptedBy: record.acceptedBy,
    acceptedByName: nameOf(names, record.acceptedBy),
    closedBy: record.closedBy,
    closedByName: nameOf(names, record.closedBy),
    closedAt: record.closedAt ? record.closedAt.toISOString() : null,
    delegatedBy: record.delegatedBy,
    delegatedByName: nameOf(names, record.delegatedBy),
    delegatedAt: record.delegatedAt ? record.delegatedAt.toISOString() : null,
    replies: record.replies.map((reply) => toReplyView(reply, names, wakes, record.photos)),
    ...(photos.length > 0 ? { photos } : {}),
    pilotiWork: wake ? agentWorkOf(wake, nameOf(names, wake.actorUserId)) : null,
    carriedFrom: linkView(record.carriedFrom, linked),
    carriedTo: linkView(record.carriedTo, linked),
    carryTarget: writable ? carryTargetOf(record, doc, carryWay) : null,
    carryPlace: record.carryPlace ?? null,
    canUndoCarry: writable && carryUndoable(record),
    canEdit: writable,
    canDelete: own && deleteRefused === null,
    deleteRefused,
    inks: inksOf(names, record, wake),
    anchor: record.anchor,
    viewpoint: record.viewpoint ? viewpointSummaryOf(record.viewpoint) : null,
    passage: passageOfRow(record),
    sourceTopicGuid: record.sourceTopicGuid ?? null,
    ...(record.sourceAuthor || record.sourceDate || record.sourceWords
      ? {
          imported: {
            author: record.sourceAuthor ?? null,
            date: record.sourceDate ? record.sourceDate.toISOString() : null,
            words: record.sourceWords ?? [],
          },
        }
      : {}),
  }
}

interface LinkedDocuments {
  names: ReadonlyMap<string, string>
  siblings: ReadonlyMap<string, readonly FindingSibling[]>
}

const NO_LINKS: LinkedDocuments = { names: new Map(), siblings: new Map() }

const linkView = (link: CarryLink | null | undefined, linked: LinkedDocuments): CarryLinkView | null => {
  const documentName = link ? linked.names.get(link.documentId) : undefined
  return link && documentName !== undefined ? { ...link, documentName } : null
}

function alsoInOf(record: AnnotationRecord, linked: LinkedDocuments): FindingLinkView[] {
  if (!record.findingGroupId) return []
  return (linked.siblings.get(record.findingGroupId) ?? []).flatMap((sibling) => {
    const documentName = linked.names.get(sibling.documentId)
    if (sibling.annotationId === record.id || documentName === undefined) return []
    const { annotationId, documentId, number, page } = sibling
    return [{ annotationId, documentId, number, page, documentName }]
  })
}

export async function linkedDocuments(session: AuthorizedSession, records: readonly AnnotationRecord[]): Promise<LinkedDocuments> {
  const groups = [...new Set(records.flatMap((record) => (record.findingGroupId ? [record.findingGroupId] : [])))]
  const found = groups.length > 0 ? await listFindingSiblings(session.organizationId, groups) : []
  const siblings = new Map<string, FindingSibling[]>()
  for (const sibling of found) siblings.set(sibling.findingGroupId, [...(siblings.get(sibling.findingGroupId) ?? []), sibling])
  const ids = new Set<string>(found.map((sibling) => sibling.documentId))
  for (const record of records) {
    if (record.carriedFrom) ids.add(record.carriedFrom.documentId)
    if (record.carriedTo) ids.add(record.carriedTo.documentId)
  }
  const names = await Promise.all(
    [...ids].map(async (id) => {
      const doc = await getAccessibleDocument(session, id, 'read').catch(() => null)
      return doc ? ([id, documentDisplayName(doc)] as const) : null
    })
  )
  return { names: new Map(names.filter((entry): entry is readonly [string, string] => entry !== null)), siblings }
}

interface CarryWay {
  to: CarryTargetView
  across: boolean
}

export async function carryWayOf(
  session: AuthorizedSession,
  doc: Document,
  records: readonly Pick<AnnotationRecord, 'status' | 'shape' | 'kind'>[]
): Promise<CarryWay | null> {
  if (!records.some(isOpenItem)) return null
  const replacing = await replacingDocumentOf(session, doc).catch((error: unknown) => {
    console.warn(`[annotations] could not read what replaces document ${doc.id}:`, error)
    return undefined
  })
  if (replacing === undefined) return null
  if (!replacing) return { to: { documentId: doc.id, documentName: documentDisplayName(doc) }, across: false }
  if (!(await canWriteDocument(session, replacing.id))) return null
  return { to: { documentId: replacing.id, documentName: documentDisplayName(replacing) }, across: true }
}

function carryTargetOf(record: AnnotationRecord, doc: Document, way: CarryWay | null): CarryTargetView | null {
  if (!way || !isOpenItem(record)) return null
  if (way.across) return record.delegatedBy ? null : way.to
  return (record.versionId ?? null) === (doc.publishedVersionId ?? null) ? null : way.to
}

export async function viewOf(session: AuthorizedSession, doc: Document, annotationId: string): Promise<AnnotationView> {
  const record = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!record) throw new NotFoundError()
  const [names, wakes, work, linked, carryWay, photos] = await Promise.all([
    namesFor(session.organizationId, doc.id),
    wakeSpansFor(session.organizationId, doc.id, [record]),
    latestWakesFor(session.organizationId, doc.id, record.id),
    linkedDocuments(session, [record]),
    carryWayOf(session, doc, [record]),
    sitePhotosOf(session, doc, [record]),
  ])
  return withSitePhotos(toView(record, doc, session, true, names, wakes, work, linked, carryWay), photos)
}

export async function documentAnnotationViews(
  session: AuthorizedSession,
  doc: Document,
  records: readonly AnnotationRecord[],
  { writable, names }: { writable: boolean; names?: Names }
): Promise<AnnotationView[]> {
  const [directory, wakes, work, linked, carryWay, photos] = await Promise.all([
    namesFor(session.organizationId, doc.id, names),
    wakeSpansFor(session.organizationId, doc.id, records),
    latestWakesFor(session.organizationId, doc.id),
    linkedDocuments(session, records),
    writable ? carryWayOf(session, doc, records) : null,
    sitePhotosOf(session, doc, records),
  ])
  return records.map((record) =>
    withSitePhotos(toView(record, doc, session, writable, directory, wakes, work, linked, carryWay), photos)
  )
}

type SitePhotos = ReadonlyMap<string, MarkSitePhotoView[]>

const sitePhotosOf = (session: AuthorizedSession, doc: Document, records: readonly AnnotationRecord[]): Promise<SitePhotos> =>
  sitePhotosOfMarks(
    session,
    doc,
    records.map((record) => record.id)
  ).catch((error: unknown) => {
    console.warn('[annotations] site photos of marks could not be read:', error)
    return new Map()
  })

const withSitePhotos = (view: AnnotationView, photos: SitePhotos): AnnotationView => {
  const shown = photos.get(view.id)
  return shown ? { ...view, sitePhotos: shown } : view
}

export async function withItsSitePhotos(session: AuthorizedSession, doc: Document, view: AnnotationView): Promise<AnnotationView> {
  return withSitePhotos(view, await sitePhotosOfMarks(session, doc, [view.id]).catch(() => new Map()))
}

export const annotationDirectory = (organizationId: string): Promise<Names> => directoryNames(organizationId)
