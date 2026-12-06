import { onAPage, writtenHere } from '@/lib/annotations/anchor-facts'
/**
 * @vitest-environment node
 *
 * A photo travels with the message it was sent with: the annotation's own photos attach in the
 * annotation's write, a reply's in the reply's, and the thread shows each under its own message.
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
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn().mockResolvedValue(new Map()) }))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/annotations/attention', async (original) => ({
  ...(await original<typeof import('@/lib/annotations/attention')>()),
  onMarksSet: vi.fn(async () => undefined),
  onMarkReplied: vi.fn(async () => undefined),
}))
vi.mock('@/lib/annotations/repository', () => ({
  AnnotationLimitReachedError: class AnnotationLimitReachedError extends Error {},
  ReplyLimitReachedError: class ReplyLimitReachedError extends Error {},
  listDocumentAnnotations: vi.fn(),
  findDocumentAnnotation: vi.fn(),
  insertDocumentAnnotations: vi.fn(),
  updateDocumentAnnotation: vi.fn(),
  deleteDocumentAnnotation: vi.fn(),
  deleteAnnotationReply: vi.fn(),
  insertAnnotationReply: vi.fn(),
}))
vi.mock('@/lib/annotation-photos/repository', () => ({ countOwnDrafts: vi.fn(), attachDraftPhotos: vi.fn() }))

import { attachDraftPhotos, countOwnDrafts } from '@/lib/annotation-photos/repository'
import { AnnotationRequestError, createAnnotation, listAnnotations, replyToAnnotation } from '@/lib/annotations/client'
import {
  findDocumentAnnotation,
  insertAnnotationReply,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  type AnnotationRecord,
} from '@/lib/annotations/repository'
import { noRoundFacts } from '@/lib/annotations/round-facts'
import type { DbTransaction } from '@/lib/db/executor'
import type { AnnotationPhotoRow } from '@/lib/db/schema/annotation-photos'
import type { DocumentAnnotationReplyRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'

import { GET as list, POST as create } from './route'
import { POST as reply } from './[annotationId]/replies/route'

type Handler = (request: Request, context?: { params?: Promise<Record<string, string>> }) => Promise<Response>

const ROUTES: Array<{ pattern: RegExp; method: string; handler: Handler; params: string[] }> = [
  { pattern: /^\/api\/documents\/([^/]+)\/annotations$/, method: 'GET', handler: list, params: ['id'] },
  { pattern: /^\/api\/documents\/([^/]+)\/annotations$/, method: 'POST', handler: create, params: ['id'] },
  { pattern: /^\/api\/documents\/([^/]+)\/annotations\/([^/]+)\/replies$/, method: 'POST', handler: reply, params: ['id', 'annotationId'] },
]

const run = async (path: string, init?: RequestInit) => {
  const url = new URL(path, 'https://example.test')
  const method = init?.method ?? 'GET'
  const route = ROUTES.find((entry) => entry.pattern.test(url.pathname) && entry.method === method)
  if (!route) throw new Error(`no route for ${method} ${url.pathname}`)
  const matched = route.pattern.exec(url.pathname) as RegExpExecArray
  const params = Object.fromEntries(route.params.map((name, index) => [name, decodeURIComponent(matched[index + 1])]))
  return route.handler(new Request(url, init), { params: Promise.resolve(params) })
}

const TX = { transaction: 'of the message' } as unknown as DbTransaction
const PARAPET = '2f1c6e0e-4f0a-4c53-9a3e-0f2b7d8f6a11'
const SITE = '7d0b9a51-3c2e-4f6a-8b1d-5e4f3a2b1c0d'
const DOC = { id: 'doc_1', organizationId: 'org_1', scope: 'project', projectId: 'proj_1', publishedVersionId: null } as Partial<Document> as Document

const RECORD: AnnotationRecord = {
  ...noRoundFacts(),
  ...onAPage(),
  id: 'ann_1',
  organizationId: 'org_1',
  documentId: 'doc_1',
  versionId: null,
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.25,
  y: 0.5,
  w: null,
  h: null,
  points: null,
  reading: null,
  kind: 'defect',
  body: 'Joint at the parapet',
  basis: null,
  finding: null,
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
  revisionNumber: null,
  replies: [],
}

const REPLY: DocumentAnnotationReplyRow = {
  ...writtenHere(),
  id: 'rep_1',
  organizationId: 'org_1',
  annotationId: 'ann_1',
  authorKind: 'person',
  body: 'Like this on site',
  createdBy: 'user_2',
  createdAt: new Date('2026-12-02T08:00:00Z'),
  addressesAgent: false,
  mentions: [],
  editedAt: null,
}

const photo = (id: string, replyId: string | null, addedBy: string): AnnotationPhotoRow => ({
  id,
  organizationId: 'org_1',
  documentId: 'doc_1',
  annotationId: 'ann_1',
  replyId,
  addedBy,
  addedAt: new Date('2026-12-02T08:00:00Z'),
  attachedAt: new Date('2026-12-02T08:00:00Z'),
  bucket: 'grid-documents',
  storageKey: `k/${id}.jpg`,
  contentType: 'image/jpeg',
  bytes: 2048,
  thumbnailKey: null,
  thumbnailContentType: null,
  thumbnailBytes: null,
  scan: 'not_required',
  scanEngine: null,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccessibleDocument).mockResolvedValue(DOC)
  vi.mocked(findDocumentAnnotation).mockResolvedValue(RECORD)
  vi.mocked(countOwnDrafts).mockImplementation(async (_org, _doc, _by, ids) => ids.length)
  vi.mocked(attachDraftPhotos).mockImplementation(async (_tx, input) => input.photoIds.length)
  vi.mocked(insertDocumentAnnotations).mockImplementation(async (_input, afterInsert) => {
    await afterInsert?.(TX, [RECORD])
    return [RECORD]
  })
  vi.mocked(insertAnnotationReply).mockImplementation(async (input, afterInsert) => {
    const row = { ...REPLY, ...input, id: 'rep_2', addressesAgent: false, mentions: [], editedAt: null }
    await afterInsert?.(TX, row)
    return row
  })
})

describe('a photo sent with a message', () => {
  it('attaches to the new annotation in the annotation’s own write', async () => {
    await createAnnotation('doc_1', { page: 1, shape: 'point', x: 0.25, y: 0.5, kind: 'defect', body: 'Joint at the parapet', photoIds: [PARAPET] }, { run })

    expect(countOwnDrafts).toHaveBeenCalledWith('org_1', 'doc_1', 'user_1', [PARAPET])
    expect(attachDraftPhotos).toHaveBeenCalledWith(TX, {
      organizationId: 'org_1',
      documentId: 'doc_1',
      addedBy: 'user_1',
      photoIds: [PARAPET],
      annotationId: 'ann_1',
      replyId: null,
    })
  })

  it('belongs to the reply it was sent with', async () => {
    await replyToAnnotation('doc_1', 'ann_1', { body: 'Like this on site', photoIds: [SITE] }, { run })

    expect(attachDraftPhotos).toHaveBeenCalledWith(TX, expect.objectContaining({ photoIds: [SITE], annotationId: 'ann_1', replyId: 'rep_2' }))
  })

  it('refuses the reply, unwritten, when a photo is not the writer’s own unsent one', async () => {
    vi.mocked(countOwnDrafts).mockResolvedValue(0)

    const refused = await replyToAnnotation('doc_1', 'ann_1', { body: 'Like this', photoIds: [SITE] }, { run }).catch((error: unknown) => error)

    expect(refused).toBeInstanceOf(AnnotationRequestError)
    expect(refused).toMatchObject({ status: 422, reason: 'not-your-draft' })
    expect(insertAnnotationReply).not.toHaveBeenCalled()
  })

  it('leaves a message without photos written as before', async () => {
    await replyToAnnotation('doc_1', 'ann_1', { body: 'Done.' }, { run })

    expect(vi.mocked(insertAnnotationReply).mock.calls[0]?.[1]).toBeUndefined()
    expect(countOwnDrafts).not.toHaveBeenCalled()
  })

  it('shows each photo under its own message in the thread', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([
      { ...RECORD, replies: [REPLY], photos: [photo(PARAPET, null, 'user_1'), photo(SITE, 'rep_1', 'user_2')] },
    ])

    const { annotations } = await listAnnotations('doc_1', run)
    const [annotation] = annotations

    expect(annotation?.photos?.map((shown) => shown.id)).toEqual([PARAPET])
    expect(annotation?.replies[0]?.photos).toEqual([{ id: SITE, addedBy: 'user_2', addedAt: '2026-12-02T08:00:00.000Z' }])
  })
})
