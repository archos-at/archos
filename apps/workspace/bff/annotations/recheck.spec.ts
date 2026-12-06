/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ConflictError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import type { Document } from '@/lib/db/schema/documents'
import type { AnnotationView } from './types'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./service', () => ({ listAnnotations: vi.fn() }))

import { getAccessibleDocument } from '@/lib/documents/access'
import { listAnnotations } from './service'
import { recheckAnnotations } from './recheck'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'a@b.test' } as AuthorizedSession

const doc = (overrides: Partial<Document>): Document =>
  ({
    id: 'doc-c',
    filename: 'EG_Index_C.pdf',
    collectionName: 'proj_abc',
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

const NEWER = doc({ id: 'doc-c', filename: 'EG_Index_C.pdf' })
const OLDER = doc({ id: 'doc-b', filename: 'EG_Index_B.pdf' })

const mark = (overrides: Partial<AnnotationView>): AnnotationView =>
  ({
    id: 'a1',
    documentId: 'doc-b',
    number: 1,
    page: 1,
    shape: 'region',
    x: 0.2,
    y: 0.3,
    w: 0.1,
    h: 0.1,
    kind: 'defect',
    body: 'Brüstung zu niedrig',
    status: 'open',
    carryTarget: { documentId: 'doc-c', documentName: 'EG_Index_C.pdf' },
    canEdit: true,
    ...overrides,
  }) as AnnotationView

const listing = (annotations: AnnotationView[]) =>
  ({ annotations, canAnnotate: true }) as unknown as Awaited<ReturnType<typeof listAnnotations>>

const mockFetch = vi.fn()
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
  vi.stubGlobal('fetch', mockFetch)
  mockFetch.mockReset()
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
    const found = [NEWER, OLDER].find((d) => d.id === id)
    if (!found) throw new NotFoundError()
    return found
  })
  vi.mocked(listAnnotations).mockResolvedValue(
    listing([
      mark({}),
      mark({ id: 'a2', number: 2, shape: 'point', w: null, h: null, body: 'Tür?', carryTarget: null }),
      mark({ id: 'a3', number: 3, status: 'resolved' }),
      mark({ id: 'a4', number: 4, shape: 'line' }),
      mark({ id: 'a5', number: 5, status: 'proposed' }),
    ]),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('recheckAnnotations', () => {
  it('sends only the open marks that are no measurement, and joins each verdict to its mark', async () => {
    mockFetch.mockResolvedValue(
      answer({
        marks: [
          { id: 'a1', placed: { page: 1, x: 0.25, y: 0.3, w: 0.1, h: 0.1 }, changed: true, verdict: 'fixed', sure: 0.8, method: 'decision', reason: null },
          { id: 'a2', placed: null, changed: false, verdict: null, sure: null, method: 'geometry', reason: 'not_aligned' },
        ],
        withheld: false,
      }),
    )

    const result = await recheckAnnotations(session, 'doc-c', 'doc-b')

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'doc-c', 'read')
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'doc-b', 'read')
    expect(listAnnotations).toHaveBeenCalledWith(session, 'doc-b')
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe('http://backend:8000/v1/collections/proj_abc/revision-recheck')
    expect(JSON.parse(init.body)).toEqual({
      older: 'EG_Index_B.pdf',
      newer: 'EG_Index_C.pdf',
      older_id: 'doc-b',
      newer_id: 'doc-c',
      marks: [
        { id: 'a1', page: 1, x: 0.2, y: 0.3, w: 0.1, h: 0.1, text: 'Brüstung zu niedrig' },
        { id: 'a2', page: 1, x: 0.2, y: 0.3, w: 0, h: 0, text: 'Tür?' },
      ],
    })
    expect(result.olderName).toBe('EG_Index_B.pdf')
    expect(result.marks.map((m) => [m.number, m.verdict, m.canCarry, m.reason])).toEqual([
      [1, 'fixed', true, null],
      [2, null, false, 'not_aligned'],
    ])
    expect(result.marks[0]).toMatchObject({ body: 'Brüstung zu niedrig', placed: { x: 0.25 }, sure: 0.8, method: 'decision' })
  })

  it('asks the backend nothing when the older Fassung has no open mark', async () => {
    vi.mocked(listAnnotations).mockResolvedValue(listing([mark({ status: 'resolved' })]))

    expect(await recheckAnnotations(session, 'doc-c', 'doc-b')).toEqual({
      olderId: 'doc-b',
      olderName: 'EG_Index_B.pdf',
      newerId: 'doc-c',
      marks: [],
      withheld: false,
    })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('refuses a pair in two projects before reading any mark', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) =>
      id === 'doc-b' ? doc({ id: 'doc-b', collectionName: 'proj_other' }) : NEWER,
    )

    await expect(recheckAnnotations(session, 'doc-c', 'doc-b')).rejects.toMatchObject({ status: 400 })
    expect(listAnnotations).not.toHaveBeenCalled()
  })

  it('says a document the backend has not read yet, and an answer it cannot read, as such', async () => {
    mockFetch.mockResolvedValueOnce(answer({ detail: 'not ingested' }, 409))
    await expect(recheckAnnotations(session, 'doc-c', 'doc-b')).rejects.toBeInstanceOf(ConflictError)

    mockFetch.mockResolvedValueOnce(answer({ marks: 'nope' }))
    await expect(recheckAnnotations(session, 'doc-c', 'doc-b')).rejects.toBeInstanceOf(UpstreamError)
  })
})
