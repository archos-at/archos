// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'

const DOC = { id: 'doc-a102', organizationId: 'org-1', projectId: 'project-1', displayName: 'A-102', filename: 'a-102.pdf' }
const ITEM_ID = '11111111-1111-4111-8111-111111111111'

const access = vi.hoisted(() => ({ requireWritableDocument: vi.fn(), PERSON: { kind: 'person' } }))
const events = vi.hoisted(() => ({ announce: vi.fn() }))
const annotations = vi.hoisted(() => ({ findDocumentAnnotation: vi.fn(), listDocumentAnnotations: vi.fn() }))
const annotationService = vi.hoisted(() => ({ updateAnnotation: vi.fn(), listAnnotations: vi.fn() }))
const meetings = vi.hoisted(() => ({
  endStaleMeetings: vi.fn(),
  findLatestMeeting: vi.fn(),
  findMeeting: vi.fn(),
  findMinutes: vi.fn(),
  findOverlappingMeeting: vi.fn(),
  findRunningMeeting: vi.fn(),
  insertMeeting: vi.fn(),
  insertMinutes: vi.fn(),
  latestRecordsOf: vi.fn(),
  listMinutes: vi.fn(),
  markMinutesSent: vi.fn(),
  openReviewSheets: vi.fn(),
  recordsOfMeeting: vi.fn(),
  roundPeopleOf: vi.fn(),
  updateMeeting: vi.fn(),
  upsertRecord: vi.fn(),
  versionNumberOf: vi.fn(),
}))

vi.mock('@/lib/annotations/annotation-access', () => access)
vi.mock('@/lib/annotations/annotation-events', () => events)
vi.mock('@/lib/annotations/repository', () => annotations)
vi.mock('@/lib/annotations/service', () => annotationService)
vi.mock('./repository', () => meetings)
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn(async () => DOC) }))
vi.mock('@/lib/drawing-reviews/repository', () => ({ findReview: vi.fn(async () => null) }))
vi.mock('@/lib/drawing-reviews/service', () => ({ reviewView: vi.fn() }))
vi.mock('@/lib/organizations/service', () => ({ getOrganizationDisplayName: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn(async () => null) }))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(async () => new Map([['user_anna', { userId: 'user_anna', name: 'Anna Berger' }]])),
}))
const inbox = vi.hoisted(() => ({ emitInboxItems: vi.fn(async () => 1) }))
vi.mock('@/lib/inbox/service', () => inbox)
vi.mock('./bcf', () => ({ minutesBcf: vi.fn() }))
const flags = vi.hoisted(() => ({ meetings: true }))
vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/feature-flags')>()),
  isReviewMeetingsEnabled: () => flags.meetings,
}))

import { findReview } from '@/lib/drawing-reviews/repository'
import { reviewView } from '@/lib/drawing-reviews/service'
import { changeMeeting, recordItem, saveMinutes } from './service'

const session = { organizationId: 'org-1', userId: 'user_miriam', name: 'Miriam Hofer', email: 'miriam@example.test' } as AuthorizedSession

const person = (personId: string, external: boolean, present = true) => ({
  meetingId: 'meeting-1',
  organizationId: 'org-1',
  personId,
  name: personId,
  label: null,
  external,
  present,
})

const meeting = (people = [person('user_miriam', false), person('user_anna', false)]) => ({
  id: 'meeting-1',
  organizationId: 'org-1',
  documentId: DOC.id,
  documentIds: [DOC.id],
  startedBy: 'user_miriam',
  startedAt: new Date(),
  endedBy: null,
  endedAt: null,
  people,
})

const item = (overrides: Record<string, unknown> = {}) => ({
  id: ITEM_ID,
  status: 'open',
  shape: 'point',
  kind: 'question',
  sharedWith: ['*'],
  createdBy: 'user_miriam',
  assigneeUserId: null,
  dueOn: null,
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  access.requireWritableDocument.mockResolvedValue(DOC)
  meetings.findRunningMeeting.mockResolvedValue(meeting())
  annotations.findDocumentAnnotation.mockResolvedValue(item())
  annotationService.updateAnnotation.mockResolvedValue({})
  meetings.upsertRecord.mockImplementation(async (values: Record<string, unknown>) => ({
    meetingId: values.meetingId,
    organizationId: values.organizationId,
    annotationId: values.annotationId,
    documentId: values.documentId,
    decision: values.decision,
    assigneeId: values.assigneeId,
    dueOn: values.dueOn,
    closed: values.closed,
    recordedBy: values.recordedBy,
    recordedAt: values.at,
  }))
})

describe('recordItem', () => {
  it('sets who acts and by when on the item itself, then keeps the decision (v6)', async () => {
    const { record } = await recordItem(session, DOC.id, {
      annotationId: ITEM_ID,
      decision: '40 × 60 cm applies. Anna adjusts shaft and lining.',
      assigneeUserId: 'user_anna',
      dueOn: '2026-12-09',
    })
    expect(annotationService.updateAnnotation).toHaveBeenCalledWith(session, DOC.id, ITEM_ID, {
      assigneeUserId: 'user_anna',
      dueOn: '2026-12-09',
      expectedStatus: 'open',
    })
    expect(meetings.upsertRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        meetingId: 'meeting-1',
        annotationId: ITEM_ID,
        decision: '40 × 60 cm applies. Anna adjusts shaft and lining.',
        assigneeId: 'user_anna',
        dueOn: '2026-12-09',
        closed: false,
        recordedBy: 'user_miriam',
      })
    )
    expect(record).toMatchObject({ assigneeId: 'user_anna', assigneeName: 'Anna Berger', dueOn: '2026-12-09', closed: false })
  })

  it('accepts a suggestion it records, and closes an item with "Close, no change"', async () => {
    annotations.findDocumentAnnotation.mockResolvedValueOnce(item({ status: 'proposed' }))
    await recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'Keep it.' })
    expect(annotationService.updateAnnotation).toHaveBeenLastCalledWith(session, DOC.id, ITEM_ID, { status: 'open', expectedStatus: 'proposed' })

    await recordItem(session, DOC.id, { annotationId: ITEM_ID, close: true })
    expect(annotationService.updateAnnotation).toHaveBeenLastCalledWith(session, DOC.id, ITEM_ID, { status: 'resolved', expectedStatus: 'open' })
    expect(meetings.upsertRecord).toHaveBeenLastCalledWith(expect.objectContaining({ closed: true, decision: null }))
  })

  it('tells the room when nothing on the item changes', async () => {
    annotations.findDocumentAnnotation.mockResolvedValueOnce(item({ assigneeUserId: 'user_anna', dueOn: '2026-12-09' }))
    await recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'As agreed.', assigneeUserId: 'user_anna', dueOn: '2026-12-09' })
    expect(annotationService.updateAnnotation).not.toHaveBeenCalled()
    expect(events.announce).toHaveBeenCalledWith(session, DOC.id, [ITEM_ID], 'updated', access.PERSON)
  })

  it('refuses an office-only item while someone from outside is present', async () => {
    meetings.findRunningMeeting.mockResolvedValueOnce(meeting([person('user_miriam', false), person('guest_jakob', true)]))
    annotations.findDocumentAnnotation.mockResolvedValueOnce(item({ sharedWith: [] }))
    const refused = recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'x', assigneeUserId: 'user_anna' })
    await expect(refused).rejects.toBeInstanceOf(UnprocessableError)
    expect(annotationService.updateAnnotation).not.toHaveBeenCalled()
    expect(meetings.upsertRecord).not.toHaveBeenCalled()
  })

  it('records an office-only item once the outside guest has left', async () => {
    meetings.findRunningMeeting.mockResolvedValueOnce(meeting([person('user_miriam', false), person('guest_jakob', true, false)]))
    annotations.findDocumentAnnotation.mockResolvedValueOnce(item({ sharedWith: [] }))
    await recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'Office matter.' })
    expect(meetings.upsertRecord).toHaveBeenCalled()
  })

  it('is refused while the review-meetings flag is off for the office', async () => {
    flags.meetings = false
    try {
      await expect(recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'x' })).rejects.toBeInstanceOf(FeatureDisabledError)
      expect(meetings.upsertRecord).not.toHaveBeenCalled()
    } finally {
      flags.meetings = true
    }
  })

  it('needs a running meeting', async () => {
    meetings.findRunningMeeting.mockResolvedValueOnce(null)
    await expect(recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'x' })).rejects.toBeInstanceOf(NotFoundError)
    const stale = { ...meeting(), startedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }
    meetings.findRunningMeeting.mockResolvedValueOnce(stale)
    await expect(recordItem(session, DOC.id, { annotationId: ITEM_ID, decision: 'x' })).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('changeMeeting', () => {
  it('tells every sheet the meeting walks, so a screen on another of its sheets follows a guest marked present', async () => {
    const walking = { ...meeting([person('user_miriam', false), person('guest_jakob', true, false)]), documentIds: [DOC.id, 'doc-a103'] }
    meetings.findRunningMeeting.mockResolvedValueOnce(walking)
    meetings.updateMeeting.mockResolvedValueOnce(true)
    meetings.findMeeting.mockResolvedValueOnce({ ...walking, people: [person('user_miriam', false), person('guest_jakob', true)] })
    annotations.listDocumentAnnotations.mockResolvedValue([])

    await changeMeeting(session, DOC.id, { present: ['user_miriam', 'guest_jakob'] })

    expect(events.announce.mock.calls.map(([, documentId, ids]) => [documentId, ids])).toEqual([
      [DOC.id, []],
      ['doc-a103', []],
    ])
  })
})

describe('saveMinutes', () => {
  const inRound = (personId: string, external: boolean) => ({ personId, name: personId, label: null, external, role: 'responds', response: null, respondedAt: null })
  const kept = { id: 'minutes-1', reviewId: 'review-1', meetingId: null, asOf: new Date('2026-12-04T15:00:00Z'), sentAt: null }
  const sent = { ...kept, sentAt: new Date('2026-12-04T15:00:01Z') }

  beforeEach(() => {
    const people = [inRound('user_anna', false), inRound('guest_jakob', true)]
    vi.mocked(findReview).mockResolvedValue({ id: 'review-1', startedAt: new Date('2026-12-01T09:00:00Z'), startedBy: 'user_miriam', people } as never)
    vi.mocked(reviewView).mockReturnValue({ id: 'review-1', startedAt: '2026-12-01T09:00:00.000Z', dueOn: null, revisionNumber: 1, people } as never)
    annotationService.listAnnotations.mockResolvedValue({ annotations: [] })
    meetings.insertMinutes.mockResolvedValue(kept)
    meetings.markMinutesSent.mockResolvedValue(sent)
  })

  it('puts sent minutes into the inbox of the colleagues on the distribution, never of a guest', async () => {
    const { minutes } = await saveMinutes(session, DOC.id, { distribution: ['user_anna', 'guest_jakob'], send: true })

    expect(inbox.emitInboxItems).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientUserId: 'user_anna',
        type: 'drawing_review.minutes_sent',
        resourceId: DOC.id,
        anchorId: 'minutes-1',
        actorUserId: 'user_miriam',
        payload: { subject: 'A-102' },
      }),
    ])
    expect(minutes.sentAt).toBe(sent.sentAt.toISOString())
  })

  it.each([
    ['saved without sending', { distribution: ['user_anna'], send: false }],
    ['meant for guests only', { distribution: ['guest_jakob'], send: true }],
  ])('tells nobody and does not count as sent when %s', async (_case, input) => {
    const { minutes } = await saveMinutes(session, DOC.id, input)
    expect(inbox.emitInboxItems).not.toHaveBeenCalled()
    expect(meetings.markMinutesSent).not.toHaveBeenCalled()
    expect(minutes.sentAt).toBeNull()
  })

  it('keeps the minutes and does not call them sent when the inbox did not take them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    inbox.emitInboxItems.mockRejectedValueOnce(new Error('db hiccup'))
    const { minutes } = await saveMinutes(session, DOC.id, { distribution: ['user_anna'], send: true })
    expect(minutes).toMatchObject({ id: 'minutes-1', sentAt: null })
    expect(meetings.markMinutesSent).not.toHaveBeenCalled()
  })
})
