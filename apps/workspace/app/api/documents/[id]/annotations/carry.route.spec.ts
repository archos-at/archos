import { onAPage } from '@/lib/annotations/anchor-facts'
/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_me',
    organizationId: 'org_1',
    email: 'miriam@buero.at',
    name: 'Miriam Hofer',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/may-open', () => ({ mayOpenDocument: vi.fn(), mayWriteDocument: vi.fn() }))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({
  shelfReaderFor: vi.fn(async () => ({ kind: 'member', userId: 'user_me' })),
}))
vi.mock('@/lib/authz/project-membership', () => ({
  PERMISSION_CHECKS_AT_ONCE: 8,
  userHoldsProjectPermission: vi.fn(),
  resolveSubjectMembership: vi.fn(),
}))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/sharing/registry', () => ({
  describeResource: () => ({ describeRef: async () => ({ title: 'Grundriss EG Index C' }) }),
}))
vi.mock('@/lib/realtime/document-channel', () => ({ publishToDocumentRoom: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({
  emitInboxItems: vi.fn().mockResolvedValue(1),
  resolveInboxItemsAnchoredOn: vi.fn().mockResolvedValue(1),
  reopenInboxItemsAnchoredOn: vi.fn().mockResolvedValue(1),
  markInboxItemsInertAnchoredOn: vi.fn().mockResolvedValue(1),
}))
vi.mock('@/lib/annotations/carry-place', () => ({
  placeOnReplacement: vi.fn(async () => null),
  placeOnNewer: vi.fn(async () => new Map()),
}))
vi.mock('@/lib/annotations/carry-repository', () => ({ undoInPlace: vi.fn(async () => true), undoAcross: vi.fn(async () => true) }))
vi.mock('@/lib/documents/version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findDocumentVersion: vi.fn() }))
vi.mock('@/lib/bim/model-queries', () => ({ findBimModelByDocument: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/annotations/attention', async (original) => ({
  ...(await original<typeof import('@/lib/annotations/attention')>()),
  onMarksSet: vi.fn(async () => undefined),
}))
vi.mock('@/lib/annotations/viewpoint-carry', () => ({
  readyModelOf: vi.fn(async () => ({ id: 'model_1' })),
  prepareViewCarry: vi.fn(async () => ({ source: { id: 'view_old' }, view: {}, kept: 2, of: 3 })),
  insertCarriedView: vi.fn(async () => ({ id: 'view_new' })),
  carryPicture: vi.fn(async () => undefined),
}))
vi.mock('@/lib/annotations/repository', () => ({
  AnnotationLimitReachedError: class AnnotationLimitReachedError extends Error {},
  ReplyLimitReachedError: class ReplyLimitReachedError extends Error {},
  AlreadyCarriedError: class AlreadyCarriedError extends Error {},
  listDocumentAnnotations: vi.fn(),
  findDocumentAnnotation: vi.fn(),
  insertDocumentAnnotations: vi.fn(),
  updateDocumentAnnotation: vi.fn(),
  carryAnnotationToDocument: vi.fn(),
  deleteDocumentAnnotation: vi.fn(),
  deleteAnnotationReply: vi.fn(),
  insertAnnotationReply: vi.fn(),
}))

import { AnnotationRequestError, createAnnotation, listAnnotations, updateAnnotation } from '@/lib/annotations/client'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import {
  AlreadyCarriedError,
  carryAnnotationToDocument,
  findDocumentAnnotation,
  insertDocumentAnnotations,
  listDocumentAnnotations,
  updateDocumentAnnotation,
  type AnnotationRecord,
} from '@/lib/annotations/repository'
import { NotFoundError } from '@/lib/api/errors'
import { placeOnReplacement } from '@/lib/annotations/carry-place'
import { undoAcross, undoInPlace } from '@/lib/annotations/carry-repository'
import { carryPicture, insertCarriedView, prepareViewCarry, readyModelOf } from '@/lib/annotations/viewpoint-carry'
import { UnprocessableError } from '@/lib/api/errors'
import { captureServer } from '@/lib/analytics/posthog-server'
import type { DocumentAnnotationRow } from '@/lib/db/schema/document-annotations'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import type { RevisionLinks } from '@/lib/documents/revision-links'
import { loadRevisionLinks } from '@/lib/documents/revision-links-loader'
import { mayOpenDocument, mayWriteDocument } from '@/lib/documents/may-open'
import type { InboxEmission } from '@/lib/inbox/service'
import { emitInboxItems, reopenInboxItemsAnchoredOn, resolveInboxItemsAnchoredOn } from '@/lib/inbox/service'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'

import { GET as list, POST as post } from './route'
import { PATCH as patch } from './[annotationId]/route'
import { noRoundFacts } from '@/lib/annotations/round-facts'

type Handler = (request: Request, context?: { params?: Promise<Record<string, string>> }) => Promise<Response>

const ROUTES: Array<{ pattern: RegExp; method: string; handler: Handler; params: string[] }> = [
  { pattern: /^\/api\/documents\/([^/]+)\/annotations$/, method: 'GET', handler: list, params: ['id'] },
  { pattern: /^\/api\/documents\/([^/]+)\/annotations$/, method: 'POST', handler: post, params: ['id'] },
  {
    pattern: /^\/api\/documents\/([^/]+)\/annotations\/([^/]+)$/,
    method: 'PATCH',
    handler: patch,
    params: ['id', 'annotationId'],
  },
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

const doc = (id: string, fields: Partial<Document> = {}) =>
  ({
    id,
    organizationId: 'org_1',
    scope: 'project',
    projectId: 'proj_1',
    folderId: null,
    filename: `${id}.pdf`,
    displayName: null,
    publishedVersionId: `${id}_ver_2`,
    ...fields,
  }) as Partial<Document> as Document

const SAME = doc('doc_a')
const B = doc('doc_b', { filename: 'Grundriss EG Index B.pdf' })
const C = doc('doc_c', { filename: 'Grundriss EG Index C.pdf' })
const DOCS = new Map([SAME, B, C].map((entry) => [entry.id, entry]))

const MARK: AnnotationRecord = {
  ...noRoundFacts(),
  ...onAPage(),
  id: 'ann_1',
  organizationId: 'org_1',
  documentId: 'doc_a',
  versionId: 'doc_a_ver_1',
  number: 4,
  page: 2,
  shape: 'region',
  x: 0.2,
  y: 0.3,
  w: 0.1,
  h: 0.05,
  points: null,
  reading: null,
  kind: 'defect',
  body: 'Brüstung unter 1,00 m',
  mentions: [],
  basis: null,
  finding: null,
  findingGroupId: null,
  findingSubject: null,
  setAsideReason: null,
  setAsideNote: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: 'user_anna',
  dueOn: '2026-10-24',
  createdBy: 'user_ben',
  createdAt: new Date('2026-10-01T08:00:00Z'),
  updatedAt: new Date('2026-10-01T08:00:00Z'),
  acceptedBy: null,
  acceptedAt: null,
  closedBy: null,
  closedAt: null,
  delegatedBy: null,
  delegatedAt: null,
  carriedFromId: null,
  revisionNumber: 1,
  replies: [],
}

const ON_B: AnnotationRecord = { ...MARK, id: 'ann_b', documentId: 'doc_b', versionId: 'doc_b_ver_2', revisionNumber: 2 }
const ON_C: AnnotationRecord = {
  ...MARK,
  id: 'ann_c',
  documentId: 'doc_c',
  versionId: 'doc_c_ver_2',
  number: 1,
  revisionNumber: 2,
  carriedFromId: 'ann_b',
  carriedFrom: { annotationId: 'ann_b', documentId: 'doc_b', number: 4 },
}

const replacedBy = (older: Document, newer: Document): Map<string, RevisionLinks> =>
  new Map([[older.id, { supersededBy: { id: newer.id, filename: newer.filename }, supersedes: [], suggestion: null, changeSummary: null }]])

async function rows(): Promise<InboxEmission[]> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  return vi.mocked(emitInboxItems).mock.calls.flatMap(([emissions]) => emissions)
}

const carry = (documentId: string, annotationId: string) =>
  updateAnnotation(documentId, annotationId, { carryToCurrent: true, expectedStatus: 'open' }, { run })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
    const found = DOCS.get(id)
    if (!found) throw new NotFoundError()
    return found
  })
  vi.mocked(loadRevisionLinks).mockResolvedValue(new Map())
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(new Map())
  vi.mocked(mayOpenDocument).mockImplementation(async (_tenant, _doc, userIds) => new Set(userIds))
  vi.mocked(mayWriteDocument).mockImplementation(async (_tenant, _doc, userIds) => new Set(userIds))
  vi.mocked(findDocumentAnnotation).mockImplementation(async (_org, documentId, id) => {
    if (id === 'ann_1') return { ...MARK, documentId }
    if (id === 'ann_b') return ON_B
    if (id === 'ann_c') return ON_C
    return null
  })
})

describe('carrying a mark to the current Fassung of its own document', () => {
  it('moves it in place, compared against its status and the Fassung it was read on, and tells only the room', async () => {
    vi.mocked(updateDocumentAnnotation).mockResolvedValue({ ...MARK, versionId: 'doc_a_ver_2' } as DocumentAnnotationRow)
    vi.mocked(findDocumentAnnotation)
      .mockResolvedValueOnce(MARK)
      .mockResolvedValueOnce({ ...MARK, versionId: 'doc_a_ver_2', revisionNumber: 2 })

    const annotation = await carry('doc_a', 'ann_1')

    expect(updateDocumentAnnotation).toHaveBeenCalledWith('org_1', 'doc_a', 'ann_1', 'open', {
      revision: { from: 'doc_a_ver_1', to: 'doc_a_ver_2' },
    })
    expect(annotation).toMatchObject({ id: 'ann_1', number: 4, onCurrentRevision: true, x: 0.2, y: 0.3 })
    expect(publishToDocumentRoom).toHaveBeenCalledWith('doc_a', expect.objectContaining({ annotationIds: ['ann_1'] }))
    expect(await rows()).toEqual([])
    expect(carryAnnotationToDocument).not.toHaveBeenCalled()
    expect(captureServer).toHaveBeenCalledWith({
      event: 'annotation_carried',
      distinctId: 'user_me',
      organizationId: 'org_1',
      properties: { document_id: 'doc_a', way: 'in_place', by: 'person' },
    })
  })

  it('changes nothing for a mark already on the current Fassung', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, versionId: 'doc_a_ver_2' })

    await expect(carry('doc_a', 'ann_1')).resolves.toMatchObject({ onCurrentRevision: true })
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
  })

  it('is a conflict when a colleague closed or carried it a moment ago', async () => {
    vi.mocked(updateDocumentAnnotation).mockResolvedValue(null)

    await expect(carry('doc_a', 'ann_1')).rejects.toMatchObject({ status: 409 })
  })

  it('carries only an open mark, and nothing else changes with it', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, status: 'resolved', closedBy: 'user_me', closedAt: new Date() })
    await expect(
      updateAnnotation('doc_a', 'ann_1', { carryToCurrent: true }, { run })
    ).rejects.toMatchObject({ status: 422 })

    const mixed = await run('/api/documents/doc_a/annotations/ann_1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ carryToCurrent: true, dueOn: '2026-11-01' }),
    })
    expect(mixed.status).toBe(400)
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
  })

  it('is refused to a reader who may not write the document', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id, intent) => {
      if (intent === 'write') throw new NotFoundError()
      return DOCS.get(id) as Document
    })

    await expect(carry('doc_a', 'ann_1')).rejects.toBeInstanceOf(AnnotationRequestError)
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
  })
})

describe('carrying a mark of a document another one replaced', () => {
  beforeEach(() => {
    vi.mocked(loadRevisionLinks).mockImplementation(async (_session, subjects) =>
      subjects[0]?.id === 'doc_b' ? replacedBy(B, C) : new Map()
    )
    vi.mocked(carryAnnotationToDocument).mockResolvedValue({ ...ON_C } as DocumentAnnotationRow)
  })

  it('sets it on the replacing document, linked back, closes the original, and asks its Zuständige there', async () => {
    const annotation = await carry('doc_b', 'ann_b')

    expect(carryAnnotationToDocument).toHaveBeenCalledWith({
      organizationId: 'org_1',
      source: ON_B,
      target: { documentId: 'doc_c', versionId: 'doc_c_ver_2' },
      values: { mentions: [], assigneeUserId: 'user_anna' },
      place: null,
      closedBy: 'user_me',
    })
    expect(annotation).toMatchObject({
      id: 'ann_c',
      documentId: 'doc_c',
      onCurrentRevision: true,
      carriedFrom: { annotationId: 'ann_b', documentId: 'doc_b', number: 4, documentName: 'Grundriss EG Index B.pdf' },
    })
    const rooms = vi.mocked(publishToDocumentRoom).mock.calls.map(([documentId, event]) => [documentId, event.kind === 'annotations.changed' ? event.change : null])
    expect(rooms).toEqual([
      ['doc_b', 'updated'],
      ['doc_c', 'created'],
    ])
    const sent = await rows()
    expect(sent.map((row) => [row.type, row.recipientUserId, row.resourceId, row.anchorId])).toEqual([
      ['annotation.assigned_to_you', 'user_anna', 'doc_c', 'ann_c'],
    ])
    expect(vi.mocked(captureServer).mock.calls.map(([capture]) => [capture.event, capture.properties])).toEqual([
      ['annotation_carried', { document_id: 'doc_b', way: 'across', by: 'person' }],
    ])
    expect(resolveInboxItemsAnchoredOn).toHaveBeenCalledWith(
      expect.objectContaining({ anchorId: 'ann_b', types: expect.arrayContaining(['annotation.assigned_to_you']) })
    )
  })

  it('asks who raised it to confirm there, not its Zuständige, once it was sent back done', async () => {
    const sent = { doneBy: 'user_anna', doneAt: new Date('2026-10-20T08:00:00Z'), sentAt: new Date('2026-10-21T08:00:00Z') }
    vi.mocked(carryAnnotationToDocument).mockResolvedValue({ ...ON_C, ...sent } as DocumentAnnotationRow)

    await carry('doc_b', 'ann_b')

    expect((await rows()).map((row) => [row.type, row.recipientUserId, row.anchorId, row.payload?.variant])).toEqual([
      ['annotation.assigned_to_you', 'user_ben', 'ann_c', 'done'],
    ])
  })

  it('lands where the recheck found it on the replacing sheet, and keeps its old place when nothing was found', async () => {
    const found = { page: 2, x: 0.3, y: 0.4, w: 0.1, h: 0.05 }
    vi.mocked(placeOnReplacement).mockResolvedValueOnce(found)

    await carry('doc_b', 'ann_b')

    expect(placeOnReplacement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'doc_b' }), expect.objectContaining({ id: 'doc_c' }), ON_B)
    expect(vi.mocked(carryAnnotationToDocument).mock.calls[0][0]).toMatchObject({ place: found })
  })

  it('follows the chain to its end, and drops a Zuständige who could not answer on the new document', async () => {
    const D = doc('doc_d', { filename: 'Grundriss EG Index D.pdf' })
    DOCS.set('doc_d', D)
    vi.mocked(loadRevisionLinks).mockImplementation(async (_session, subjects) => {
      if (subjects[0]?.id === 'doc_b') return replacedBy(B, C)
      if (subjects[0]?.id === 'doc_c') return replacedBy(C, D)
      return new Map()
    })
    vi.mocked(mayWriteDocument).mockImplementation(async () => new Set())

    await carry('doc_b', 'ann_b')

    expect(vi.mocked(carryAnnotationToDocument).mock.calls[0]?.[0]).toMatchObject({
      target: { documentId: 'doc_d', versionId: 'doc_d_ver_2' },
      values: { assigneeUserId: null },
    })
    DOCS.delete('doc_d')
  })

  it('refuses a second carry, a colleague’s earlier move, and a mark the agent is working', async () => {
    vi.mocked(carryAnnotationToDocument).mockRejectedValueOnce(new AlreadyCarriedError())
    await expect(carry('doc_b', 'ann_b')).rejects.toMatchObject({ status: 409 })

    vi.mocked(carryAnnotationToDocument).mockResolvedValueOnce(null)
    await expect(carry('doc_b', 'ann_b')).rejects.toMatchObject({ status: 409 })

    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...ON_B, delegatedBy: 'user_me', delegatedAt: new Date() })
    await expect(carry('doc_b', 'ann_b')).rejects.toMatchObject({ status: 422, reason: 'delegated' })
    expect(carryAnnotationToDocument).toHaveBeenCalledTimes(2)
  })

  it('carries a mark on a passage only to a text file, with its words and no place read from a drawing', async () => {
    const quoted: AnnotationRecord = { ...ON_B, anchor: 'passage', passageExact: 'Raumhöhe 2,50 m', passagePrefix: null, passageSuffix: null }
    vi.mocked(findDocumentAnnotation).mockResolvedValue(quoted)
    await expect(carry('doc_b', 'ann_b')).rejects.toMatchObject({ status: 422, reason: 'not-a-text' })
    expect(carryAnnotationToDocument).not.toHaveBeenCalled()

    DOCS.set('doc_c', { ...C, filename: 'Baubeschreibung Index C.md', contentType: 'text/markdown' })
    await carry('doc_b', 'ann_b')
    DOCS.set('doc_c', C)
    expect(placeOnReplacement).not.toHaveBeenCalled()
    expect(vi.mocked(carryAnnotationToDocument).mock.calls[0][0]).toMatchObject({ source: quoted, place: null })
  })

  it('needs the right to write the replacing document too', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id, intent) => {
      if (id === 'doc_c' && intent === 'write') throw new NotFoundError()
      return DOCS.get(id) as Document
    })

    await expect(carry('doc_b', 'ann_b')).rejects.toMatchObject({ status: 404 })
    expect(carryAnnotationToDocument).not.toHaveBeenCalled()
  })
})

describe('carrying a mark on a building model', () => {
  const ON_VIEW: AnnotationRecord = { ...MARK, anchor: 'view', page: 1, shape: 'point', w: null, h: null }
  const tx = {} as never

  it('writes its new view in the transaction that moves it to the current Fassung, then copies the picture', async () => {
    vi.mocked(updateDocumentAnnotation).mockImplementation(async (...args) => {
      const row = { ...ON_VIEW, versionId: 'doc_a_ver_2' } as DocumentAnnotationRow
      await args[5]?.(tx, row)
      return row
    })
    vi.mocked(findDocumentAnnotation)
      .mockResolvedValueOnce(ON_VIEW)
      .mockResolvedValueOnce({ ...ON_VIEW, versionId: 'doc_a_ver_2', revisionNumber: 2 })

    await carry('doc_a', 'ann_1')

    expect(readyModelOf).toHaveBeenCalledWith(expect.anything(), SAME)
    expect(prepareViewCarry).toHaveBeenCalledWith(expect.anything(), 'ann_1', 'model_1')
    expect(insertCarriedView).toHaveBeenCalledWith(tx, expect.anything(), expect.objectContaining({ kept: 2, of: 3 }), { doc: SAME, annotationId: 'ann_1' })
    expect(carryPicture).toHaveBeenCalledWith(expect.objectContaining({ kept: 2 }), SAME, { id: 'view_new' })
  })

  it('leaves a mark on a page without a view', async () => {
    vi.mocked(updateDocumentAnnotation).mockResolvedValue({ ...MARK, versionId: 'doc_a_ver_2' } as DocumentAnnotationRow)
    vi.mocked(findDocumentAnnotation).mockResolvedValueOnce(MARK).mockResolvedValueOnce({ ...MARK, versionId: 'doc_a_ver_2' })

    await carry('doc_a', 'ann_1')

    expect(readyModelOf).not.toHaveBeenCalled()
    expect(vi.mocked(updateDocumentAnnotation).mock.calls[0]?.[5]).toBeUndefined()
    expect(insertCarriedView).not.toHaveBeenCalled()
  })

  it('moves nothing while the new Fassung of the model is still being read', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValue(ON_VIEW)
    vi.mocked(readyModelOf).mockRejectedValueOnce(new UnprocessableError('still being read', { reason: 'model-not-ready' }))

    await expect(carry('doc_a', 'ann_1')).rejects.toMatchObject({ status: 422, reason: 'model-not-ready' })
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
    expect(insertCarriedView).not.toHaveBeenCalled()
  })

  it('carries it to the model that replaced its own, its view in the same transaction, with no place read from a drawing', async () => {
    const VIEW_ON_B: AnnotationRecord = { ...ON_B, anchor: 'view', page: 1, shape: 'point', w: null, h: null }
    vi.mocked(findDocumentAnnotation).mockResolvedValue(VIEW_ON_B)
    vi.mocked(loadRevisionLinks).mockResolvedValue(replacedBy(B, C))
    vi.mocked(carryAnnotationToDocument).mockImplementation(async (input) => {
      const row = { ...ON_C, anchor: 'view' } as DocumentAnnotationRow
      await input.afterInsert?.(tx, row)
      return row
    })

    await carry('doc_b', 'ann_b')

    expect(placeOnReplacement).not.toHaveBeenCalled()
    expect(vi.mocked(carryAnnotationToDocument).mock.calls[0][0]).toMatchObject({ place: null, source: VIEW_ON_B })
    expect(readyModelOf).toHaveBeenCalledWith(expect.anything(), C)
    expect(insertCarriedView).toHaveBeenCalledWith(tx, expect.anything(), expect.anything(), { doc: C, annotationId: 'ann_c' })
    expect(carryPicture).toHaveBeenCalledWith(expect.anything(), C, { id: 'view_new' })
  })
})

describe('what a list offers to carry, and where to', () => {
  const D = doc('doc_d', { filename: 'Grundriss EG Index D.pdf' })
  const chain = async (_session: unknown, subjects: readonly { id: string }[]) => {
    if (subjects[0]?.id === 'doc_b') return replacedBy(B, C)
    if (subjects[0]?.id === 'doc_c') return replacedBy(C, D)
    return new Map<string, RevisionLinks>()
  }
  const targets = async (documentId: string) =>
    Object.fromEntries((await listAnnotations(documentId, run)).annotations.map((mark) => [mark.id, mark.carryTarget]))

  beforeEach(() => DOCS.set('doc_d', D))
  afterEach(() => DOCS.delete('doc_d'))

  it('names the document itself for an open mark of an earlier Fassung, and nothing for one on the current Fassung or closed', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([
      MARK,
      { ...MARK, id: 'ann_now', versionId: 'doc_a_ver_2' },
      { ...MARK, id: 'ann_done', status: 'resolved', closedBy: 'user_me', closedAt: new Date() },
    ])

    expect(await targets('doc_a')).toEqual({
      ann_1: { documentId: 'doc_a', documentName: 'doc_a.pdf' },
      ann_now: null,
      ann_done: null,
    })
  })

  it('names the end of the chain, where the carry lands (B→C→D lands in D), and nothing for a mark the agent works', async () => {
    vi.mocked(loadRevisionLinks).mockImplementation(chain)
    vi.mocked(listDocumentAnnotations).mockResolvedValue([
      ON_B,
      { ...ON_B, id: 'ann_delegated', delegatedBy: 'user_me', delegatedAt: new Date() },
    ])

    expect(await targets('doc_b')).toEqual({
      ann_b: { documentId: 'doc_d', documentName: 'Grundriss EG Index D.pdf' },
      ann_delegated: null,
    })
  })

  it('offers nothing where the carry would be refused: a replacing document the reader may not write, or a source they may not', async () => {
    vi.mocked(loadRevisionLinks).mockImplementation(chain)
    vi.mocked(listDocumentAnnotations).mockResolvedValue([ON_B])
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id, intent) => {
      if (id === 'doc_d' && intent === 'write') throw new NotFoundError()
      return DOCS.get(id) as Document
    })
    expect(await targets('doc_b')).toEqual({ ann_b: null })

    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id, intent) => {
      if (id === 'doc_b' && intent === 'write') throw new NotFoundError()
      return DOCS.get(id) as Document
    })
    expect(await targets('doc_b')).toEqual({ ann_b: null })
  })

  it('answers the list, offering no carry, when the chain cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(loadRevisionLinks).mockRejectedValue(new Error('listing down'))
    vi.mocked(listDocumentAnnotations).mockResolvedValue([ON_B])

    expect(await targets('doc_b')).toEqual({ ann_b: null })
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('the links a carried mark shows', () => {
  it('names the other document only to a reader who may open it', async () => {
    const ORIGINAL: AnnotationRecord = {
      ...ON_B,
      status: 'resolved',
      closedBy: 'user_me',
      closedAt: new Date(),
      carriedTo: { annotationId: 'ann_c', documentId: 'doc_c', number: 1 },
    }
    vi.mocked(listDocumentAnnotations).mockResolvedValue([ORIGINAL])

    const shown = await listAnnotations('doc_b', run)
    expect(shown.annotations[0]?.carriedTo).toEqual({
      annotationId: 'ann_c',
      documentId: 'doc_c',
      number: 1,
      documentName: 'Grundriss EG Index C.pdf',
    })

    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
      if (id === 'doc_c') throw new NotFoundError()
      return DOCS.get(id) as Document
    })
    const hidden = await listAnnotations('doc_b', run)
    expect(hidden.annotations[0]?.carriedTo).toBeNull()
  })
})

describe('an Anmerkung set on the Fassung on screen', () => {
  const EARLIER = '7f0c2a9d-7e4b-4c35-8a1e-2b6d9c0f4e11'
  const pin = { page: 2, shape: 'point' as const, x: 0.4, y: 0.6, body: 'Sockelleiste fehlt' }

  it('is stored on the earlier Fassung it names, as a defect, and carried to the current one at once', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue({ id: EARLIER } as DocumentVersion)
    const stored = { ...MARK, id: 'ann_new', versionId: EARLIER, shape: 'point', w: null, h: null } as AnnotationRecord
    vi.mocked(insertDocumentAnnotations).mockResolvedValue([stored])
    vi.mocked(findDocumentAnnotation).mockResolvedValueOnce(stored).mockResolvedValue({ ...stored, versionId: 'doc_a_ver_2' })
    vi.mocked(updateDocumentAnnotation).mockResolvedValue({ ...stored, versionId: 'doc_a_ver_2' })

    const annotation = await createAnnotation('doc_a', { ...pin, versionId: EARLIER }, { run })

    expect(findDocumentVersion).toHaveBeenCalledWith(EARLIER, 'doc_a', 'org_1')
    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0]?.[0]).toMatchObject({
      versionId: EARLIER,
      marks: [expect.objectContaining({ kind: 'defect', body: 'Sockelleiste fehlt' })],
    })
    expect(updateDocumentAnnotation).toHaveBeenCalledWith('org_1', 'doc_a', 'ann_new', 'open', {
      revision: { from: EARLIER, to: 'doc_a_ver_2' },
    })
    expect(annotation).toMatchObject({ id: 'ann_new', onCurrentRevision: true })
  })

  it('is stored on the current Fassung when it names none, and nothing is carried', async () => {
    vi.mocked(insertDocumentAnnotations).mockResolvedValue([{ ...MARK, id: 'ann_new', versionId: 'doc_a_ver_2' }])
    vi.mocked(findDocumentAnnotation).mockResolvedValue({ ...MARK, id: 'ann_new', versionId: 'doc_a_ver_2' })

    await createAnnotation('doc_a', pin, { run })

    expect(findDocumentVersion).not.toHaveBeenCalled()
    expect(vi.mocked(insertDocumentAnnotations).mock.calls[0]?.[0]).toMatchObject({ versionId: 'doc_a_ver_2' })
    expect(updateDocumentAnnotation).not.toHaveBeenCalled()
  })

  it('is refused when the Fassung it names belongs to another document', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(null)

    await expect(createAnnotation('doc_a', { ...pin, versionId: EARLIER }, { run })).rejects.toMatchObject({ status: 422 })
    expect(insertDocumentAnnotations).not.toHaveBeenCalled()
  })
})

describe('„Rückgängig“ on an Anmerkung a new Fassung carried', () => {
  const before = { versionId: 'doc_a_ver_1', page: 2, x: 0.2, y: 0.3, w: 0.1, h: 0.05 }
  const CARRIED: AnnotationRecord = { ...MARK, versionId: 'doc_a_ver_2', page: 3, x: 0.4, carryPlace: 'unchecked', carryBefore: before }
  const CARRIED_TO_C: AnnotationRecord = { ...ON_C, carryPlace: 'placed' }
  const undo = (documentId: string, annotationId: string) => updateAnnotation(documentId, annotationId, { undoCarry: true }, { run })

  it('offers it on the row, with where the pin landed', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([CARRIED, MARK])

    const { annotations } = await listAnnotations('doc_a', run)

    expect(annotations.map((mark) => [mark.page, mark.carryPlace, mark.canUndoCarry])).toEqual([
      [2, null, false],
      [3, 'unchecked', true],
    ])
  })

  it('puts it back where it was in place, so this Fassung does not take it again', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValueOnce(CARRIED).mockResolvedValueOnce({ ...MARK, carryDeclinedTo: 'doc_a_ver_2' })

    const annotation = await undo('doc_a', 'ann_1')

    expect(undoInPlace).toHaveBeenCalledWith(CARRIED)
    expect(annotation).toMatchObject({ id: 'ann_1', page: 2, x: 0.2, carryPlace: null, canUndoCarry: false })
    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'annotation_carry_undone', properties: { document_id: 'doc_a', way: 'in_place', by: 'person' } })
    )
  })

  it('dismisses the copy on the replacing document as the person who pressed it and opens the original again', async () => {
    vi.mocked(findDocumentAnnotation).mockImplementation(async (_org, _doc, id) => (id === 'ann_c' ? CARRIED_TO_C : ON_B))

    const annotation = await undo('doc_c', 'ann_c')

    expect(undoAcross).toHaveBeenCalledWith(CARRIED_TO_C, 'ann_b', 'user_me')
    expect(annotation).toMatchObject({ id: 'ann_b', documentId: 'doc_b' })
    expect(publishToDocumentRoom).toHaveBeenCalledWith('doc_c', expect.objectContaining({ annotationIds: ['ann_c'], change: 'updated' }))
  })

  it('asks again on the original what the carry had settled there, and settles what was asked on the copy', async () => {
    const carriedAt = new Date('2026-10-22T08:00:00Z')
    const settled: AnnotationRecord = { ...ON_B, status: 'resolved', closedBy: 'user_me', closedAt: carriedAt }
    vi.mocked(findDocumentAnnotation).mockImplementation(async (_org, _doc, id) => (id === 'ann_c' ? CARRIED_TO_C : settled))

    await undo('doc_c', 'ann_c')

    await vi.waitFor(() => expect(reopenInboxItemsAnchoredOn).toHaveBeenCalledTimes(1))
    expect(reopenInboxItemsAnchoredOn).toHaveBeenCalledWith(
      expect.objectContaining({ anchorId: 'ann_b', resolvedSince: carriedAt, types: expect.arrayContaining(['annotation.assigned_to_you', 'annotation.mentioned']) })
    )
    expect(vi.mocked(resolveInboxItemsAnchoredOn).mock.calls.map(([settling]) => settling.anchorId)).toEqual(['ann_c'])
  })

  it('takes back a copy someone answered on the newer Fassung too, and refuses a mark no Fassung carried', async () => {
    const reply = { id: 'reply_1' } as AnnotationRecord['replies'][number]
    vi.mocked(findDocumentAnnotation).mockImplementation(async (_org, _doc, id) => (id === 'ann_c' ? { ...CARRIED_TO_C, replies: [reply] } : ON_B))
    await undo('doc_c', 'ann_c')
    expect(undoAcross).toHaveBeenCalledWith(expect.objectContaining({ id: 'ann_c' }), 'ann_b', 'user_me')
    vi.mocked(undoAcross).mockClear()

    vi.mocked(findDocumentAnnotation).mockResolvedValueOnce(MARK)
    await expect(undo('doc_a', 'ann_1')).rejects.toMatchObject({ status: 422 })
    expect(undoAcross).not.toHaveBeenCalled()
    expect(undoInPlace).not.toHaveBeenCalled()
  })

  it('is a conflict when it moved on a moment ago, and changes nothing else with it', async () => {
    vi.mocked(findDocumentAnnotation).mockResolvedValueOnce(CARRIED)
    vi.mocked(undoInPlace).mockResolvedValueOnce(false)
    await expect(undo('doc_a', 'ann_1')).rejects.toMatchObject({ status: 409 })

    const mixed = await run('/api/documents/doc_a/annotations/ann_1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ undoCarry: true, body: 'anders' }),
    })
    expect(mixed.status).toBe(400)
  })
})
