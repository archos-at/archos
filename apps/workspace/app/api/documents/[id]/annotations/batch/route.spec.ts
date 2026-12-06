import { onAPage } from '@/lib/annotations/anchor-facts'
/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_1',
    organizationId: 'org_1',
    email: 'a@example.test',
    name: 'Anna Berger',
    role: 'member',
    permissions: [],
  }),
}))

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => ({ PERMISSION_CHECKS_AT_ONCE: 8, userHoldsProjectPermission: vi.fn(), resolveSubjectMembership: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/annotations/attention', async (original) => ({
  ...(await original<typeof import('@/lib/annotations/attention')>()),
  onMarksSet: vi.fn(async () => undefined),
}))
vi.mock('@/lib/annotations/repository', () => ({
  AnnotationLimitReachedError: class AnnotationLimitReachedError extends Error {},
  ReplyLimitReachedError: class ReplyLimitReachedError extends Error {},
  listDocumentAnnotations: vi.fn(),
  listFindingSiblings: vi.fn(async () => []),
  findDocumentAnnotation: vi.fn(),
  insertDocumentAnnotations: vi.fn(),
}))

vi.mock('@/lib/annotations/set-aside-repository', () => ({ listSetAsideFindings: vi.fn(async () => []) }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn(async () => ({ kind: 'person' })) }))
vi.mock('@/lib/annotations/carry-place', () => ({ placeOnNewer: vi.fn(async () => new Map()) }))
vi.mock('@/lib/plan-checks/repository', () => ({ noteNotRaisedOnRunningChecks: vi.fn(async () => undefined) }))

import { ForbiddenError } from '@/lib/api/errors'
import { listSetAsideFindings, type SetAsideRow } from '@/lib/annotations/set-aside-repository'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { placeOnNewer } from '@/lib/annotations/carry-place'
import { noteNotRaisedOnRunningChecks } from '@/lib/plan-checks/repository'
import { createAnnotationBatch } from '@/lib/annotations/client'
import { onMarksSet } from '@/lib/annotations/attention'
import {
  AnnotationLimitReachedError,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  type AnnotationRecord,
} from '@/lib/annotations/repository'
import type { CreateAnnotationBatchRequest } from '@/lib/annotations/batch-wire'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'

import { POST } from './route'
import { noRoundFacts } from '@/lib/annotations/round-facts'

const run = async (path: string, init?: RequestInit) => {
  const id = decodeURIComponent(/^\/api\/documents\/([^/]+)\/annotations\/batch$/.exec(path)?.[1] ?? '')
  return POST(new Request(new URL(path, 'https://example.test'), init), { params: Promise.resolve({ id }) })
}

const DOC = {
  id: 'doc_1',
  organizationId: 'org_1',
  scope: 'project',
  projectId: 'proj_1',
  filename: 'Grundriss_EG.pdf',
  publishedVersionId: 'ver_2',
} as Partial<Document> as Document

const record = (id: string, number: number, values: Partial<AnnotationRecord>): AnnotationRecord => ({
  ...noRoundFacts(),
  ...onAPage(),
  id,
  organizationId: 'org_1',
  documentId: 'doc_1',
  versionId: 'ver_2',
  number,
  page: 1,
  shape: 'region',
  x: 0.1,
  y: 0.2,
  w: 0.05,
  h: 0.05,
  points: null,
  reading: null,
  kind: 'defect',
  body: 'Door',
  basis: null,
  finding: 'deviation',
  findingGroupId: null,
  findingSubject: null,
  setAsideReason: null,
  setAsideNote: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  dueOn: null,
  createdBy: 'user_1',
  createdAt: new Date('2026-12-01T08:00:00Z'),
  updatedAt: new Date('2026-12-01T08:00:00Z'),
  acceptedBy: null,
  acceptedAt: null,
  closedBy: null,
  closedAt: null,
  delegatedBy: null,
  delegatedAt: null,
  carriedFromId: null,
  mentions: [],
  revisionNumber: 2,
  replies: [],
  ...values,
})

const DOORS: CreateAnnotationBatchRequest = {
  annotations: [
    { page: 1, shape: 'region', x: 0.1, y: 0.2, w: 0.05, h: 0.05, kind: 'defect', body: 'Door 1 of 2', finding: 'deviation' },
    { page: 1, shape: 'region', x: 0.6, y: 0.7, w: 0.05, h: 0.05, kind: 'defect', body: 'Door 2 of 2', finding: 'deviation' },
  ],
}

let writable = true
beforeEach(() => {
  vi.clearAllMocks()
  writable = true
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, _id, intent) => {
    if (intent === 'write' && !writable) throw new ForbiddenError()
    return DOC
  })
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(
    new Map([['user_1', { userId: 'user_1', email: null, name: 'Anna Berger', profilePictureUrl: null }]])
  )
  const rows = [
    record('ann_7', 7, { body: 'Door 1 of 2' }),
    record('ann_8', 8, { body: 'Door 2 of 2', x: 0.6, y: 0.7 }),
  ]
  vi.mocked(insertDocumentAnnotations).mockResolvedValue(rows)
  vi.mocked(listDocumentAnnotations).mockResolvedValue([record('ann_1', 1, { finding: null }), ...rows])
})

describe('POST /api/documents/[id]/annotations/batch', () => {
  it('sets every place in one insert, as findings of the person, and tells the room and the document’s people once', async () => {
    const { annotations: created, notRaised } = await createAnnotationBatch('doc_1', DOORS, { peerId: 'peer_abcdef12', run })

    expect(notRaised).toEqual([])
    expect(created.map((mark) => [mark.id, mark.number, mark.finding])).toEqual([
      ['ann_7', 7, 'deviation'],
      ['ann_8', 8, 'deviation'],
    ])
    expect(insertDocumentAnnotations).toHaveBeenCalledTimes(1)
    const input = vi.mocked(insertDocumentAnnotations).mock.calls[0][0]
    expect(input).toMatchObject({ organizationId: 'org_1', documentId: 'doc_1', versionId: 'ver_2', authorKind: 'person', createdBy: 'user_1' })
    expect(input.marks).toHaveLength(2)
    expect(input.marks[0]).toMatchObject({ shape: 'region', kind: 'defect', finding: 'deviation', body: 'Door 1 of 2' })
    expect(input.marks[0].findingGroupId).not.toBe(input.marks[1].findingGroupId)
    expect(getAccessibleDocument).toHaveBeenCalledWith(expect.anything(), 'doc_1', 'write')
    expect(publishToDocumentRoom).toHaveBeenCalledTimes(1)
    expect(publishToDocumentRoom).toHaveBeenCalledWith(
      'doc_1',
      expect.objectContaining({
        annotationIds: ['ann_7', 'ann_8'],
        change: 'created',
        actor: expect.objectContaining({ kind: 'person', peerId: 'peer_abcdef12' }),
      })
    )
    await vi.waitFor(() => expect(onMarksSet).toHaveBeenCalledTimes(1))
  })

  it('links them all as one finding under a shared group', async () => {
    const group = '0b6f3c1e-1d2a-4f5b-9c8d-7e6f5a4b3c2d'
    await createAnnotationBatch('doc_1', { ...DOORS, findingGroupId: group }, { run })

    const { marks } = vi.mocked(insertDocumentAnnotations).mock.calls[0][0]
    expect(marks.map((mark) => mark.findingGroupId)).toEqual([group, group])
  })

  it('refuses a reader who may not write, and writes nothing', async () => {
    writable = false
    await expect(createAnnotationBatch('doc_1', DOORS, { run })).rejects.toMatchObject({ status: 403 })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('refuses a measurement, more than 200 places and a shared group over a mark that is no finding', async () => {
    const line = { page: 1, shape: 'line', x: 0.1, y: 0.1, points: [[0.1, 0.1], [0.2, 0.1]], kind: 'hint', body: 'Wall' }
    const tooMany = { annotations: Array.from({ length: 201 }, () => DOORS.annotations[0]) }
    const ungrouped = {
      findingGroupId: '0b6f3c1e-1d2a-4f5b-9c8d-7e6f5a4b3c2d',
      annotations: [{ ...DOORS.annotations[0], finding: null }],
    }
    for (const body of [{ annotations: [line] }, tooMany, ungrouped, { annotations: [] }]) {
      await expect(createAnnotationBatch('doc_1', body as CreateAnnotationBatchRequest, { run })).rejects.toMatchObject({ status: 400 })
    }
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('refuses the whole batch when the document would pass its limit', async () => {
    vi.mocked(insertDocumentAnnotations).mockRejectedValue(new AnnotationLimitReachedError())
    await expect(createAnnotationBatch('doc_1', DOORS, { run })).rejects.toMatchObject({ status: 422 })
    expect(publishToDocumentRoom).not.toHaveBeenCalled()
  })
})

const setAside = (values: Partial<SetAsideRow>): SetAsideRow => ({
  id: 'ann_set_aside',
  documentId: 'doc_1',
  number: 3,
  page: 1,
  x: 0.1,
  y: 0.2,
  w: 0.05,
  h: 0.05,
  body: 'Door 1 of 2',
  finding: 'deviation',
  findingSubject: null,
  setAsideReason: 'intended',
  setAsideNote: 'Sliding door on purpose',
  closedBy: 'user_1',
  closedAt: new Date('2026-11-20T10:00:00Z'),
  ...values,
})

describe('a finding set aside earlier is not raised again', () => {
  it('leaves out a count finding set aside at the same place on this document, and says so with its reason', async () => {
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({})])
    vi.mocked(insertDocumentAnnotations).mockResolvedValue([record('ann_8', 8, { body: 'Door 2 of 2', x: 0.6, y: 0.7 })])

    const { annotations, notRaised } = await createAnnotationBatch('doc_1', DOORS, { run })

    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0][0].marks.map((mark) => mark.body)).toEqual(['Door 2 of 2'])
    expect(annotations.map((mark) => mark.id)).toEqual(['ann_8'])
    expect(notRaised).toEqual([
      expect.objectContaining({
        annotationId: 'ann_set_aside',
        number: 3,
        reason: 'intended',
        note: 'Sliding door on purpose',
        setAsideByName: 'Anna Berger',
        setAsideAt: '2026-11-20T10:00:00.000Z',
      }),
    ])
    expect(listSetAsideFindings).toHaveBeenCalledWith('org_1', ['doc_1'], ['deviation'])
    expect(noteNotRaisedOnRunningChecks).toHaveBeenCalledWith('org_1', 'doc_1', ['ann_set_aside'])
    expect(vi.mocked(noteNotRaisedOnRunningChecks).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(insertDocumentAnnotations).mock.invocationCallOrder[0]
    )
  })

  it('notes the held-back finding on the running checks before it answers, and fails rather than lose the note', async () => {
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({})])
    vi.mocked(noteNotRaisedOnRunningChecks).mockRejectedValueOnce(new Error('connection reset'))
    await expect(createAnnotationBatch('doc_1', DOORS, { run })).rejects.toMatchObject({ status: 500 })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })

  it('raises it when the subject differs: another room in the same place is another finding', async () => {
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({ findingSubject: 'Room 0.12' })])
    const withSubjects = {
      annotations: DOORS.annotations.map((mark, index) => ({ ...mark, subject: index === 0 ? 'Room 0.14' : 'Room 0.15' })),
    }
    const { notRaised } = await createAnnotationBatch('doc_1', withSubjects, { run })
    expect(notRaised).toEqual([])
    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0][0].marks).toHaveLength(2)
  })

  it('holds back a room-schedule deviation with the same room number written another way', async () => {
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({ findingSubject: 'Raum 1.04' })])
    const { notRaised } = await createAnnotationBatch(
      'doc_1',
      { annotations: [{ ...DOORS.annotations[0], subject: 'raum 1-4' }, DOORS.annotations[1]] },
      { run }
    )
    expect(notRaised.map((item) => item.annotationId)).toEqual(['ann_set_aside'])
  })

  it('maps a finding set aside on the previous revision to its place on this one before it compares', async () => {
    vi.mocked(loadRevisionLinks).mockResolvedValue(
      new Map([['doc_1', { supersededBy: null, supersedes: [{ id: 'doc_0', filename: 'Grundriss_EG_B.pdf' }], suggestion: null, changeSummary: null }]])
    )
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({ documentId: 'doc_0', x: 0.3, y: 0.4 })])
    vi.mocked(placeOnNewer).mockResolvedValue(new Map([['ann_set_aside', { page: 1, x: 0.1, y: 0.2, w: 0.05, h: 0.05 }]]))

    const { notRaised } = await createAnnotationBatch('doc_1', DOORS, { run })

    expect(listSetAsideFindings).toHaveBeenCalledWith('org_1', ['doc_1', 'doc_0'], ['deviation'])
    expect(placeOnNewer).toHaveBeenCalledWith(expect.anything(), expect.anything(), DOC, [expect.objectContaining({ id: 'ann_set_aside' })])
    expect(notRaised.map((item) => item.annotationId)).toEqual(['ann_set_aside'])
    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0][0].marks.map((mark) => mark.body)).toEqual(['Door 2 of 2'])
  })

  it('raises it again when the alignment cannot place the earlier finding on this revision', async () => {
    vi.mocked(loadRevisionLinks).mockResolvedValue(
      new Map([['doc_1', { supersededBy: null, supersedes: [{ id: 'doc_0', filename: 'Grundriss_EG_B.pdf' }], suggestion: null, changeSummary: null }]])
    )
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({ documentId: 'doc_0' })])
    vi.mocked(placeOnNewer).mockResolvedValue(new Map())

    const { notRaised } = await createAnnotationBatch('doc_1', DOORS, { run })

    expect(notRaised).toEqual([])
    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0][0].marks).toHaveLength(2)
  })

  it('writes nothing when every place was set aside earlier', async () => {
    vi.mocked(listSetAsideFindings).mockResolvedValue([setAside({}), setAside({ id: 'ann_other', number: 4, x: 0.6, y: 0.7 })])
    const { annotations, notRaised } = await createAnnotationBatch('doc_1', DOORS, { run })
    expect(annotations).toEqual([])
    expect(notRaised).toHaveLength(2)
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })
})
