import 'server-only'
import { ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isReviewMeetingsEnabled } from '@/lib/authz/feature-flags'
import type { Document } from '@/lib/db/schema/documents'
import type { ReviewMeetingRecordRow, ReviewMinutesRow } from '@/lib/db/schema/review-meetings'
import { getAccessibleDocument } from '@/lib/documents/access'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { PERSON, requireWritableDocument } from '@/lib/annotations/annotation-access'
import { announce } from '@/lib/annotations/annotation-events'
import { isMeasureShape } from '@/lib/annotations/measure-shapes'
import { findDocumentAnnotation, listDocumentAnnotations, type AnnotationRecord } from '@/lib/annotations/repository'
import { listAnnotations, updateAnnotation } from '@/lib/annotations/service'
import type { UpdateAnnotationRequest } from '@/lib/annotations/types'
import { findReview } from '@/lib/drawing-reviews/repository'
import { reviewView } from '@/lib/drawing-reviews/service'
import { getOrganizationDisplayName } from '@/lib/organizations/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { minutesBcf } from './bcf'
import { composeMinutes, itemTitle, minutesOf } from './minutes'
import { tellOfMinutes } from './minutes-notice'
import {
  endStaleMeetings,
  findLatestMeeting,
  findMeeting,
  findMinutes,
  findOverlappingMeeting,
  findRunningMeeting,
  insertMeeting,
  insertMinutes,
  latestRecordsOf,
  listMinutes,
  markMinutesSent,
  openReviewSheets,
  recordsOfMeeting,
  roundPeopleOf,
  updateMeeting,
  upsertRecord,
  versionNumberOf,
  type MeetingPersonValues,
  type MeetingRecord,
} from './repository'
import { hidesOfficeOnly, isOfficeOnly } from './walk'
import {
  ALL_CONTENTS,
  changeMeetingRequestSchema,
  MAX_MEETING_SHEETS,
  minutesContentSchema,
  recordItemRequestSchema,
  saveMinutesRequestSchema,
  startMeetingRequestSchema,
  type ChangeMeetingRequest,
  type DocumentMeetingResponse,
  type MeetingProposal,
  type MeetingRecordView,
  type MeetingView,
  type MinutesContent,
  type MinutesContents,
  type MinutesCopy,
  type MinutesDraftResponse,
  type MinutesPerson,
  type MinutesRead,
  type MinutesSummary,
  type RecordItemRequest,
  type SaveMinutesRequest,
  type StartMeetingRequest,
  type WalkSheet,
} from './wire'

const DAY_MS = 24 * 60 * 60 * 1000
const officeDay = (at: Date) => calendarDayIn(OFFICE_TIME_ZONE, at)
const sheetName = (doc: Pick<Document, 'displayName' | 'filename'>) => doc.displayName ?? doc.filename
const isStale = (meeting: Pick<MeetingRecord, 'startedAt' | 'endedAt'>, now = Date.now()) =>
  meeting.endedAt === null && now - meeting.startedAt.getTime() > DAY_MS

const walkable = (row: Pick<AnnotationRecord, 'status' | 'shape' | 'kind'>) =>
  (row.status === 'open' || row.status === 'proposed') && !isMeasureShape(row.shape) && row.kind !== 'change'

async function readable(session: AuthorizedSession, documentId: string): Promise<Document | null> {
  return getAccessibleDocument(session, documentId, 'read').catch(() => null)
}

async function walkSheets(session: AuthorizedSession, documentIds: readonly string[]): Promise<WalkSheet[]> {
  const sheets = await Promise.all(
    documentIds.map(async (documentId) => {
      const doc = await readable(session, documentId)
      if (!doc) return null
      const rows = await listDocumentAnnotations(session.organizationId, doc.id)
      return {
        documentId: doc.id,
        name: sheetName(doc),
        items: rows
          .filter(walkable)
          .map((row) => ({ annotationId: row.id, number: row.number, title: itemTitle(row), officeOnly: isOfficeOnly(row) }))
          .sort((a, b) => a.number - b.number),
      }
    })
  )
  return sheets.filter((sheet): sheet is WalkSheet => sheet !== null)
}

async function meetingView(session: AuthorizedSession, meeting: MeetingRecord): Promise<MeetingView> {
  return {
    id: meeting.id,
    documentId: meeting.documentId,
    startedBy: meeting.startedBy,
    startedAt: meeting.startedAt.toISOString(),
    day: officeDay(meeting.startedAt),
    endedAt: meeting.endedAt ? meeting.endedAt.toISOString() : null,
    people: meeting.people.map((person) => ({
      personId: person.personId,
      name: person.name,
      label: person.label,
      external: person.external,
      present: person.present,
    })),
    sheets: await walkSheets(session, meeting.documentIds),
  }
}

async function namesOf(organizationId: string, documentId: string): Promise<(personId: string | null) => string | null> {
  const [directory, review] = await Promise.all([
    loadOrganizationDirectory(organizationId),
    findReview(organizationId, documentId).catch(() => null),
  ])
  const guests = new Map((review?.people ?? []).map((person) => [person.personId, person.name]))
  return (personId) => (personId ? (guests.get(personId) ?? directory.get(personId)?.name ?? personId) : null)
}

const recordView =
  (nameOf: (personId: string | null) => string | null) =>
  (row: ReviewMeetingRecordRow): MeetingRecordView => ({
    meetingId: row.meetingId,
    annotationId: row.annotationId,
    documentId: row.documentId,
    decision: row.decision,
    assigneeId: row.assigneeId,
    assigneeName: nameOf(row.assigneeId),
    dueOn: row.dueOn,
    closed: row.closed,
    recordedBy: row.recordedBy,
    recordedAt: row.recordedAt.toISOString(),
    day: officeDay(row.recordedAt),
  })

const minutesSummary = (row: Pick<ReviewMinutesRow, 'id' | 'reviewId' | 'meetingId' | 'asOf' | 'sentAt'>): MinutesSummary => ({
  id: row.id,
  reviewId: row.reviewId,
  meetingId: row.meetingId,
  asOf: row.asOf.toISOString(),
  day: officeDay(row.asOf),
  sentAt: row.sentAt ? row.sentAt.toISOString() : null,
  sentDay: row.sentAt ? officeDay(row.sentAt) : null,
})

function requireMeetings(session: AuthorizedSession): void {
  if (!isReviewMeetingsEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.reviewMeetings)
}

export async function readDocumentMeeting(session: AuthorizedSession, documentId: string): Promise<DocumentMeetingResponse> {
  requireMeetings(session)
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const [running, records, minutes, nameOf] = await Promise.all([
    findRunningMeeting(session.organizationId, doc.id),
    latestRecordsOf(session.organizationId, doc.id),
    listMinutes(session.organizationId, doc.id),
    namesOf(session.organizationId, doc.id),
  ])
  return {
    meeting: running && !isStale(running) ? await meetingView(session, running) : null,
    records: records.map(recordView(nameOf)),
    minutes: minutes.map(minutesSummary),
    proposal: null,
  }
}

async function defaultSet(session: AuthorizedSession, doc: Document): Promise<Document[]> {
  if (!doc.projectId) return [doc]
  const candidates = (await openReviewSheets(session.organizationId, doc.projectId)).filter((id) => id !== doc.id).slice(0, MAX_MEETING_SHEETS - 1)
  const others = (await Promise.all(candidates.map((id) => readable(session, id)))).filter(
    (other): other is Document => other !== null && other.projectId === doc.projectId
  )
  return [doc, ...others].sort((a, b) => sheetName(a).localeCompare(sheetName(b), undefined, { numeric: true }))
}

async function chosenSet(session: AuthorizedSession, doc: Document, documentIds: readonly string[] | undefined): Promise<Document[]> {
  if (!documentIds) return defaultSet(session, doc)
  const ids = [...new Set(documentIds.includes(doc.id) ? documentIds : [doc.id, ...documentIds])]
  const sheets = await Promise.all(ids.map((id) => (id === doc.id ? Promise.resolve(doc) : readable(session, id))))
  if (sheets.some((sheet) => sheet === null || sheet.projectId !== doc.projectId)) {
    throw new UnprocessableError('A meeting walks sheets of one project that you can open.', { field: 'documentIds' })
  }
  return sheets as Document[]
}

async function invitedPeople(session: AuthorizedSession, documentIds: readonly string[]): Promise<Omit<MeetingPersonValues, 'present'>[]> {
  const [round, directory] = await Promise.all([
    roundPeopleOf(session.organizationId, documentIds),
    loadOrganizationDirectory(session.organizationId),
  ])
  const self = round.find((person) => person.personId === session.userId)
  const me = {
    personId: session.userId,
    name: self?.name ?? directory.get(session.userId)?.name ?? session.name ?? session.userId,
    label: self?.label ?? null,
    external: false,
  }
  return [
    me,
    ...round
      .filter((person) => person.personId !== session.userId)
      .map((person) => ({ personId: person.personId, name: person.name, label: person.label, external: person.external })),
  ]
}

export async function readMeetingProposal(session: AuthorizedSession, documentId: string): Promise<{ proposal: MeetingProposal }> {
  requireMeetings(session)
  const doc = await requireWritableDocument(session, documentId)
  const sheets = await defaultSet(session, doc)
  const people = await invitedPeople(
    session,
    sheets.map((sheet) => sheet.id)
  )
  return { proposal: { sheets: sheets.map((sheet) => ({ documentId: sheet.id, name: sheetName(sheet) })), people } }
}

function announceMeeting(session: AuthorizedSession, documentIds: readonly string[]): void {
  for (const documentId of documentIds) announce(session, documentId, [], 'updated', PERSON)
}

export async function startMeeting(session: AuthorizedSession, documentId: string, input: StartMeetingRequest): Promise<{ meeting: MeetingView }> {
  requireMeetings(session)
  const parsed = startMeetingRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const sheets = await chosenSet(session, doc, parsed.documentIds)
  const ids = sheets.map((sheet) => sheet.id)
  const invited = await invitedPeople(session, ids)
  const known = new Set(invited.map((person) => person.personId))
  if (parsed.present.some((personId) => !known.has(personId))) {
    throw new UnprocessableError('Only someone in the review is marked present.', { field: 'present', reason: 'not-in-review' })
  }
  await endStaleMeetings(session.organizationId, ids, new Date(Date.now() - DAY_MS))
  if (await findOverlappingMeeting(session.organizationId, ids)) {
    throw new ConflictError('A meeting is already running on one of these sheets.')
  }
  const here = new Set([session.userId, ...parsed.present])
  const id = await insertMeeting({
    organizationId: session.organizationId,
    documentId: doc.id,
    documentIds: ids,
    startedBy: session.userId,
    people: invited.map((person) => ({ ...person, present: here.has(person.personId) })),
  })
  if (!id) throw new ConflictError('A meeting is already running on this sheet.')
  announceMeeting(session, ids)
  return { meeting: await meetingView(session, (await findMeeting(session.organizationId, id)) as MeetingRecord) }
}

async function runningOn(session: AuthorizedSession, doc: Document): Promise<MeetingRecord> {
  const running = await findRunningMeeting(session.organizationId, doc.id)
  if (!running || isStale(running)) throw new NotFoundError('No meeting is running on this sheet.')
  return running
}

export async function changeMeeting(session: AuthorizedSession, documentId: string, input: ChangeMeetingRequest): Promise<{ meeting: MeetingView }> {
  requireMeetings(session)
  const parsed = changeMeetingRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const running = await runningOn(session, doc)
  const known = new Set(running.people.map((person) => person.personId))
  if (parsed.present?.some((personId) => !known.has(personId))) {
    throw new UnprocessableError('Only someone asked to the meeting is marked present.', { field: 'present', reason: 'not-in-meeting' })
  }
  const done = await updateMeeting({
    organizationId: session.organizationId,
    meetingId: running.id,
    present: parsed.present,
    end: parsed.end ? { by: session.userId, at: new Date() } : undefined,
  })
  if (!done) throw new ConflictError('The meeting ended in the meantime.')
  announceMeeting(session, running.documentIds)
  return { meeting: await meetingView(session, (await findMeeting(session.organizationId, running.id)) as MeetingRecord) }
}

export async function recordItem(session: AuthorizedSession, documentId: string, input: RecordItemRequest): Promise<{ record: MeetingRecordView }> {
  requireMeetings(session)
  const parsed = recordItemRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const running = await runningOn(session, doc)
  const item = await findDocumentAnnotation(session.organizationId, doc.id, parsed.annotationId)
  if (!item) throw new NotFoundError()
  if (!walkable(item)) throw new ConflictError('Only an open annotation is recorded in a meeting.')
  if (hidesOfficeOnly(running.people) && isOfficeOnly(item)) {
    throw new UnprocessableError('An office-only item is not on screen while someone from outside the office is present.', {
      reason: 'office-only',
    })
  }
  const changes: UpdateAnnotationRequest = {}
  if (parsed.assigneeUserId !== undefined && parsed.assigneeUserId !== item.assigneeUserId) changes.assigneeUserId = parsed.assigneeUserId
  if (parsed.dueOn !== undefined && parsed.dueOn !== item.dueOn) changes.dueOn = parsed.dueOn
  if (parsed.close) changes.status = item.status === 'proposed' ? 'dismissed' : 'resolved'
  else if (item.status === 'proposed') changes.status = 'open'
  if (Object.keys(changes).length > 0) {
    await updateAnnotation(session, doc.id, item.id, { ...changes, expectedStatus: item.status })
  } else {
    announce(session, doc.id, [item.id], 'updated', PERSON)
  }
  const row = await upsertRecord({
    organizationId: session.organizationId,
    meetingId: running.id,
    documentId: doc.id,
    annotationId: item.id,
    decision: parsed.decision ?? null,
    assigneeId: parsed.assigneeUserId !== undefined ? parsed.assigneeUserId : item.assigneeUserId,
    dueOn: parsed.dueOn !== undefined ? parsed.dueOn : item.dueOn,
    closed: parsed.close === true,
    recordedBy: session.userId,
    at: new Date(),
  })
  return { record: recordView(await namesOf(session.organizationId, doc.id))(row) }
}

interface Draft {
  content: MinutesContent
  candidates: MinutesDraftResponse['candidates']
  reviewId: string | null
  meetingId: string | null
  asOf: Date
}

async function draftOf(session: AuthorizedSession, doc: Document, contents: MinutesContents): Promise<Draft> {
  const organizationId = session.organizationId
  const [list, review, latest, office, project, directory, published] = await Promise.all([
    listAnnotations(session, doc.id),
    findReview(organizationId, doc.id),
    findLatestMeeting(organizationId, doc.id),
    getOrganizationDisplayName(organizationId),
    doc.projectId ? findProjectInOrg(doc.projectId, organizationId).catch(() => null) : null,
    loadOrganizationDirectory(organizationId),
    versionNumberOf(organizationId, doc.publishedVersionId ?? null),
  ])
  const round = review ? reviewView(review) : null
  const meeting = latest && (!review || latest.startedAt >= review.startedAt) ? latest : null
  const records = meeting ? await recordsOfMeeting(organizationId, meeting.id, doc.id) : []
  const reviewer = round?.people.find((person) => person.role === 'reviews')
  const decider = reviewer?.name ?? directory.get(review?.startedBy ?? session.userId)?.name ?? session.name ?? null
  const asOf = new Date()
  const content = minutesOf({
    documentId: doc.id,
    sheet: sheetName(doc),
    office,
    project: project?.name ?? null,
    revisionNumber: published ?? round?.revisionNumber ?? null,
    asOf,
    day: officeDay(asOf),
    annotations: list.annotations,
    review: round,
    meeting: meeting
      ? {
          startedAt: meeting.startedAt.toISOString(),
          endedAt: meeting.endedAt ? meeting.endedAt.toISOString() : null,
          day: officeDay(meeting.startedAt),
          people: meeting.people,
        }
      : null,
    records,
    decider,
    contents,
  })
  const candidates = (round?.people ?? [])
    .filter((person) => person.personId !== session.userId)
    .map((person) => ({
      personId: person.personId,
      name: person.name,
      label: person.label,
      external: person.external,
      ticked: person.role !== 'follows',
    }))
  return { content, candidates, reviewId: review?.id ?? null, meetingId: meeting?.id ?? null, asOf }
}

export async function readMinutesDraft(session: AuthorizedSession, documentId: string, copy: MinutesCopy): Promise<MinutesDraftResponse> {
  requireMeetings(session)
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const { content, candidates } = await draftOf(session, doc, ALL_CONTENTS)
  const distribution = candidates.filter((person) => person.ticked).map(({ ticked: _, ...person }) => person)
  const withDistribution = { ...content, distribution }
  return copy === 'office' ? { content: withDistribution, candidates } : { content: composeMinutes(withDistribution, 'external'), candidates: [] }
}

export async function saveMinutes(session: AuthorizedSession, documentId: string, input: SaveMinutesRequest): Promise<MinutesRead> {
  requireMeetings(session)
  const parsed = saveMinutesRequestSchema.parse(input)
  const doc = await requireWritableDocument(session, documentId)
  const draft = await draftOf(session, doc, parsed.contents)
  const byId = new Map(draft.candidates.map((person) => [person.personId, person]))
  const distribution: MinutesPerson[] = parsed.distribution.map((personId) => {
    const person = byId.get(personId)
    if (!person) throw new UnprocessableError('Minutes go only to people in the review.', { field: 'distribution', reason: 'not-in-review' })
    return { personId: person.personId, name: person.name, label: person.label, external: person.external }
  })
  const content: MinutesContent = { ...draft.content, distribution }
  const kept = await insertMinutes({
    organizationId: session.organizationId,
    documentId: doc.id,
    reviewId: draft.reviewId,
    meetingId: draft.meetingId,
    asOf: draft.asOf,
    content,
    distribution: distribution.map((person) => person.personId),
    createdBy: session.userId,
  })
  const sent = parsed.send && (await tellOfMinutes(doc, kept.id, distribution, session.userId))
  const row = (sent && (await markMinutesSent(session.organizationId, kept.id, { by: session.userId, at: new Date() }))) || kept
  announce(session, doc.id, [], 'updated', PERSON)
  return { minutes: minutesSummary(row), content: composeMinutes(content, 'office') }
}

export async function readMinutes(session: AuthorizedSession, documentId: string, minutesId: string, copy: MinutesCopy): Promise<MinutesRead> {
  requireMeetings(session)
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const row = await findMinutes(session.organizationId, doc.id, minutesId)
  if (!row) throw new NotFoundError()
  return { minutes: minutesSummary(row), content: composeMinutes(minutesContentSchema.parse(row.content), copy) }
}

export async function readMinutesBcf(
  session: AuthorizedSession,
  documentId: string,
  minutesId: string
): Promise<{ filename: string; bytes: Uint8Array; topics: number }> {
  const { content } = await readMinutes(session, documentId, minutesId, 'office')
  return minutesBcf(content, session.name ?? session.email)
}
