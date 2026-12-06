/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { BadRequestError, UnprocessableError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import type { ProjectAnnotationRecord } from './project-repository'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/can-write', () => ({ canWriteDocument: vi.fn() }))
vi.mock('@/lib/agent-api/acting-session', () => ({ currentActingSession: vi.fn() }))
vi.mock('./project-repository', () => ({ listProjectAnnotationPage: vi.fn() }))
vi.mock('./site-photo-repository', async (actual) => ({
  photoTakenAt: (await actual<typeof import('./site-photo-repository')>()).photoTakenAt,
  storeSitePhotoVerdicts: vi.fn(),
  listPhotoMarks: vi.fn(),
  dismissMarkSitePhoto: vi.fn(),
}))
vi.mock('./service', () => ({ updateAnnotation: vi.fn() }))
vi.mock('./annotation-replies', () => ({ replyToAnnotation: vi.fn() }))
vi.mock('./annotation-views', () => ({ viewOf: vi.fn() }))
vi.mock('./annotation-events', () => ({ announce: vi.fn() }))
vi.mock('./annotation-access', () => ({ PERSON: { kind: 'person' }, requireWritableDocument: vi.fn() }))
vi.mock('@/lib/user-preferences/person-locale', () => ({ personLocale: vi.fn().mockResolvedValue('en') }))
vi.mock('./site-photo-evidence', () => ({
  visibility: vi.fn().mockResolvedValue({ reader: { kind: 'member', userId: 'user-1' }, hiddenFolderIds: [] }),
}))

import { currentActingSession } from '@/lib/agent-api/acting-session'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import { listProjectAnnotationPage } from './project-repository'
import { checkSitePhoto, decideSitePhotoProposal, readSitePhotoCheck } from './site-photo'
import { dismissMarkSitePhoto, listPhotoMarks, storeSitePhotoVerdicts, type PhotoMarkRow } from './site-photo-repository'
import { requireWritableDocument } from './annotation-access'
import { replyToAnnotation } from './annotation-replies'
import { viewOf } from './annotation-views'
import { updateAnnotation } from './service'
import { ConflictError } from '@/lib/api/errors'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'a@b.test' } as AuthorizedSession

const doc = (overrides: Partial<Document>): Document =>
  ({
    id: 'photo',
    filename: 'Site 2026-12-01 10-00-00.jpg',
    displayName: null,
    collectionName: 'proj_abc',
    contentType: 'image/jpeg',
    scope: 'project',
    projectId: 'p1',
    folderId: null,
    lifecycle: 'active',
    authoredBy: 'user',
    publishedVersionId: null,
    status: 'completed',
    screeningOutcome: 'clean',
    contentHash: 'h',
    screenedHash: 'h',
    createdBy: 'user-1',
    ...overrides,
  }) as Document

const PHOTO = doc({})
const PLAN = doc({ id: 'plan', filename: 'EG.pdf', contentType: 'application/pdf' })
const READ_ONLY_PLAN = doc({ id: 'plan-ro', filename: 'OG.pdf', contentType: 'application/pdf' })
const RESTRICTED_PLAN = doc({ id: 'plan-x', filename: 'UG.pdf', collectionName: 'proj_abc_r0123456789ab' })

const record = (id: string, document: Document, overrides: Partial<ProjectAnnotationRecord> = {}) =>
  ({
    id,
    documentId: document.id,
    document,
    number: Number(id.replace(/\D/g, '')) || 1,
    page: 1,
    shape: 'region',
    x: 0.2,
    y: 0.3,
    w: 0.1,
    h: 0.1,
    kind: 'defect',
    body: `Note ${id}`,
    status: 'open',
    replies: [],
    ...overrides,
  }) as unknown as ProjectAnnotationRecord

const mockFetch = vi.fn()
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const said = (overrides: Record<string, unknown> = {}) => ({
  marks: [],
  asked: 3,
  decided: true,
  withheld: [],
  unread: [],
  photo_unread: false,
  ...overrides,
})

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockReset()
  vi.mocked(getAccessibleDocument).mockResolvedValue(PHOTO)
  vi.mocked(canWriteDocument).mockImplementation(async (_session, id) => id !== READ_ONLY_PLAN.id)
  vi.mocked(currentActingSession).mockReturnValue(undefined)
  vi.mocked(storeSitePhotoVerdicts).mockResolvedValue(new Date('2026-12-02T10:00:00Z'))
  vi.mocked(listPhotoMarks).mockResolvedValue([])
  vi.mocked(listProjectAnnotationPage).mockResolvedValue({
    records: [
      record('m1', PLAN),
      record('m2', READ_ONLY_PLAN),
      record('m3', PLAN),
      record('m4', RESTRICTED_PLAN),
      record('m5', PHOTO),
    ],
    next: null,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

const row = (over: Partial<PhotoMarkRow>): PhotoMarkRow => ({
  annotationId: 'm1',
  documentId: 'plan',
  documentName: 'EG.pdf',
  number: 1,
  kind: 'defect',
  body: 'a',
  page: 1,
  status: 'open',
  verdict: 'fixed',
  checkedAt: new Date('2026-12-02T09:00:00Z'),
  dismissed: false,
  ...over,
})

const sent = () => JSON.parse(String(mockFetch.mock.calls[0][1].body))

describe('checkSitePhoto', () => {
  it('shows the photo and the project’s open marks, never one in a restricted folder or on the photo itself', async () => {
    mockFetch.mockResolvedValue(answer(said()))

    await checkSitePhoto(session, 'photo')

    expect(mockFetch.mock.calls[0][0]).toBe('http://backend:8000/v1/site-photo-check')
    const body = sent()
    expect(body.photo).toEqual({ collection: 'proj_abc', file_name: PHOTO.filename, document_id: 'photo' })
    expect(body.marks.map((m: { id: string }) => m.id)).toEqual(['m1', 'm2', 'm3'])
    expect(body.marks[0]).toMatchObject({ document_id: 'plan', page: 1, x: 0.2, y: 0.3, w: 0.1, h: 0.1, text: 'Note m1' })
    expect(vi.mocked(getAccessibleDocument)).toHaveBeenCalledWith(session, 'photo', 'write')
    expect(vi.mocked(listProjectAnnotationPage).mock.calls[0][2]).toMatchObject({ statuses: ['open'] })
  })

  it('stores each mark the photo shows as evidence and forgets the ones a full check did not find', async () => {
    mockFetch.mockResolvedValue(
      answer(
        said({
          marks: [
            { id: 'm1', concerns: 0.8, verdict: 'fixed', sure: 0.9 },
            { id: 'm2', concerns: 0.7, verdict: 'fixed', sure: 0.8 },
          ],
        }),
      ),
    )

    const result = await checkSitePhoto(session, 'photo')

    expect(storeSitePhotoVerdicts).toHaveBeenCalledWith({
      organizationId: 'org-1',
      photoDocumentId: 'photo',
      shown: [
        { annotationId: 'm1', verdict: 'fixed' },
        { annotationId: 'm2', verdict: 'fixed' },
      ],
      notShown: ['m3'],
      checkedBy: 'user-1',
      checkedByKind: 'person',
    })
    expect(result.outcome).toBe('checked')
    expect(result.checkedAt).toBe('2026-12-02T10:00:00.000Z')
    expect(result.marks.map(({ annotationId, verdict, proposal, canEdit }) => ({ annotationId, verdict, proposal, canEdit }))).toEqual([
      { annotationId: 'm1', verdict: 'fixed', proposal: 'resolve', canEdit: true },
      { annotationId: 'm2', verdict: 'fixed', proposal: null, canEdit: false },
    ])
  })

  it('never resolves a mark: the check writes evidence and nothing else', async () => {
    mockFetch.mockResolvedValue(answer(said({ marks: [{ id: 'm1', concerns: 0.9, verdict: 'fixed', sure: 0.95 }] })))

    await checkSitePhoto(session, 'photo')

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(Object.keys(vi.mocked(storeSitePhotoVerdicts).mock.calls[0][0])).not.toContain('status')
  })

  it('keeps earlier evidence when a decision did not run, and says the check was partial', async () => {
    mockFetch.mockResolvedValue(answer(said({ decided: false, marks: [{ id: 'm3', concerns: 0.6, verdict: 'still', sure: 0.7 }] })))

    const result = await checkSitePhoto(session, 'photo')

    expect(result.outcome).toBe('partly')
    expect(vi.mocked(storeSitePhotoVerdicts).mock.calls[0][0]).toMatchObject({ notShown: [], shown: [{ annotationId: 'm3', verdict: 'still' }] })
  })

  it('says a check that did not run as failed, never as "shows nothing", and stores nothing', async () => {
    mockFetch.mockResolvedValue(answer(said({ decided: false })))

    const result = await checkSitePhoto(session, 'photo')

    expect(result.outcome).toBe('failed')
    expect(storeSitePhotoVerdicts).not.toHaveBeenCalled()
  })

  it('says an unreadable photo as such', async () => {
    mockFetch.mockResolvedValue(answer(said({ photo_unread: true, decided: false, asked: 0 })))

    expect((await checkSitePhoto(session, 'photo')).outcome).toBe('unreadable')
  })

  it('records the agent as the checker when it runs the operation', async () => {
    vi.mocked(currentActingSession).mockReturnValue({} as ReturnType<typeof currentActingSession>)
    mockFetch.mockResolvedValue(answer(said({ marks: [{ id: 'm1', concerns: 0.9, verdict: 'unclear', sure: 0.6 }] })))

    await checkSitePhoto(session, 'photo')

    expect(vi.mocked(storeSitePhotoVerdicts).mock.calls[0][0].checkedByKind).toBe('agent')
  })

  it('records an upload as the checker when the upload started it', async () => {
    mockFetch.mockResolvedValue(answer(said({ marks: [{ id: 'm1', concerns: 0.8, verdict: 'fixed', sure: 0.9 }] })))

    await checkSitePhoto(session, 'photo', { by: 'upload' })

    expect(vi.mocked(storeSitePhotoVerdicts).mock.calls[0][0].checkedByKind).toBe('upload')
  })

  it('proposes nothing again for a mark the person said not yet to on this photo', async () => {
    mockFetch.mockResolvedValue(answer(said({ marks: [{ id: 'm1', concerns: 0.8, verdict: 'fixed', sure: 0.9 }] })))
    vi.mocked(listPhotoMarks).mockResolvedValue([row({ annotationId: 'm1', dismissed: true })])

    const result = await checkSitePhoto(session, 'photo')

    expect(result.marks).toMatchObject([{ annotationId: 'm1', verdict: 'fixed', dismissed: true, proposal: null }])
  })

  it('asks no model when the project has no open marks', async () => {
    vi.mocked(listProjectAnnotationPage).mockResolvedValue({ records: [], next: null })

    const result = await checkSitePhoto(session, 'photo')

    expect(mockFetch).not.toHaveBeenCalled()
    expect(result).toMatchObject({ outcome: 'checked', marks: [], asked: 0 })
  })

  it.each([
    ['a file that is no photo', doc({ contentType: 'application/pdf' }), BadRequestError],
    ['a chat attachment', doc({ scope: 'session', projectId: null }), BadRequestError],
    ['a photo in a restricted folder', doc({ collectionName: 'proj_abc_r0123456789ab' }), UnprocessableError],
  ])('refuses %s', async (_name, photo, error) => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(photo)

    await expect(checkSitePhoto(session, 'photo')).rejects.toBeInstanceOf(error)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('readSitePhotoCheck', () => {
  it('reads the photo’s stored marks, with the proposal only for an open one the reader may change', async () => {
    vi.mocked(listPhotoMarks).mockResolvedValue([
      { annotationId: 'm1', documentId: 'plan', documentName: 'EG.pdf', number: 1, kind: 'defect', body: 'a', page: 1, status: 'open', verdict: 'fixed', checkedAt: new Date('2026-12-02T09:00:00Z'), dismissed: false },
      { annotationId: 'm3', documentId: 'plan', documentName: 'EG.pdf', number: 3, kind: 'defect', body: 'b', page: 1, status: 'resolved', verdict: 'fixed', checkedAt: new Date('2026-12-01T09:00:00Z'), dismissed: false },
    ])

    const result = await readSitePhotoCheck(session, 'photo')

    expect(vi.mocked(getAccessibleDocument)).toHaveBeenCalledWith(session, 'photo', 'read')
    expect(result.outcome).toBe('checked')
    expect(result.checkedAt).toBe('2026-12-02T09:00:00.000Z')
    expect(result.marks.map(({ open, proposal }) => ({ open, proposal }))).toEqual([
      { open: true, proposal: 'resolve' },
      { open: false, proposal: null },
    ])
  })

  it('says a photo never checked as never', async () => {
    vi.mocked(listPhotoMarks).mockResolvedValue([])

    expect((await readSitePhotoCheck(session, 'photo')).outcome).toBe('never')
  })
})

describe('decideSitePhotoProposal', () => {
  const taken = doc({ createdAt: new Date('2026-12-02T08:00:00Z'), metadata: { capture: { capturedAt: '2026-11-30T07:15:00Z' } } })

  beforeEach(() => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(taken)
    vi.mocked(listPhotoMarks).mockResolvedValue([row({})])
    vi.mocked(replyToAnnotation).mockResolvedValue({ annotation: { id: 'm1', status: 'resolved' }, replyId: 'r', wake: 'none' } as never)
    vi.mocked(requireWritableDocument).mockResolvedValue(PLAN)
    vi.mocked(viewOf).mockResolvedValue({ id: 'm1', status: 'open' } as never)
  })

  it('closes the mark, then notes which photo showed it fixed and when it was taken', async () => {
    const result = await decideSitePhotoProposal(session, 'photo', 'm1', 'close')

    expect(updateAnnotation).toHaveBeenCalledWith(session, 'plan', 'm1', { status: 'resolved', expectedStatus: 'open' }, { kind: 'person' })
    expect(vi.mocked(replyToAnnotation).mock.calls[0][3]).toEqual({
      body: `Closed: looks fixed on the site photo “${PHOTO.filename}” of Nov 30, 2026.`,
    })
    expect(vi.mocked(updateAnnotation).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(replyToAnnotation).mock.invocationCallOrder[0])
    expect(result.annotation).toMatchObject({ status: 'resolved' })
  })

  it('says not yet for this photo only, and closes nothing', async () => {
    await decideSitePhotoProposal(session, 'photo', 'm1', 'not_yet')

    expect(requireWritableDocument).toHaveBeenCalledWith(session, 'plan')
    expect(dismissMarkSitePhoto).toHaveBeenCalledWith({ organizationId: 'org-1', annotationId: 'm1', photoDocumentId: 'photo' }, 'user-1')
    expect(updateAnnotation).not.toHaveBeenCalled()
  })

  it('refuses a mark the photo does not show fixed', async () => {
    vi.mocked(listPhotoMarks).mockResolvedValue([row({ verdict: 'unclear' })])

    await expect(decideSitePhotoProposal(session, 'photo', 'm1', 'close')).rejects.toBeInstanceOf(UnprocessableError)
    expect(updateAnnotation).not.toHaveBeenCalled()
  })

  it('refuses to close a mark someone closed meanwhile', async () => {
    vi.mocked(listPhotoMarks).mockResolvedValue([row({ status: 'resolved' })])

    await expect(decideSitePhotoProposal(session, 'photo', 'm1', 'close')).rejects.toBeInstanceOf(ConflictError)
  })

  it('answers 404 for a mark the photo is not linked to, or the reader may not see', async () => {
    vi.mocked(listPhotoMarks).mockResolvedValue([])

    await expect(decideSitePhotoProposal(session, 'photo', 'm1', 'not_yet')).rejects.toMatchObject({ status: 404 })
    expect(dismissMarkSitePhoto).not.toHaveBeenCalled()
  })
})
