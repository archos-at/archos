import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/office-shelf/service', () => ({ deleteOfficeShelfDocument: vi.fn() }))
vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/search/refresh-rows', () => ({ refreshSearchRows: vi.fn(async () => undefined) }))
vi.mock('./version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  DOCUMENT_VERSION_LIST_LIMIT: 200,
  insertDocumentVersion: vi.fn(async (values: Record<string, unknown>) => ({
    id: 'version_1',
    state: 'published',
    versionNumber: 1,
    ...values,
  })),
  insertPublishedVersion: vi.fn(async (values: Record<string, unknown>) => ({
    version: { id: 'version_1', state: 'published', versionNumber: 1, ...values },
    superseded: [],
  })),
  listDocumentVersions: vi.fn().mockResolvedValue([]),
  findDocumentVersion: vi.fn().mockResolvedValue(null),
  findPublishedVersion: vi.fn().mockResolvedValue(null),
  findOpenVersion: vi.fn().mockResolvedValue(null),
  listDocumentVersionSummaries: vi.fn().mockResolvedValue([]),
  compareAndSwapVersionState: vi.fn().mockResolvedValue(null),
  promoteVersionToPublished: vi.fn().mockResolvedValue(null),
  setDocumentLifecycle: vi.fn(),
  listDocumentVersionObjects: vi.fn().mockResolvedValue([]),
}))

vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/storage/upload-limit', () => ({
  assertFileSizeAllowed: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/projects/repository', () => ({
  findProjectInOrg: vi.fn(),
}))

vi.mock('@/lib/backend-proxy', () => ({
  getBackendUrl: vi.fn().mockReturnValue('http://backend:8000'),
}))

vi.mock('@/lib/audit/service', () => ({
  recordAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn().mockResolvedValue({ displayName: null, defaultLocale: 'de', settings: {} }),
}))

vi.mock('@/lib/upload-screening/project-repository', () => ({
  findProjectScreeningOverride: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/lib/documents/vlm-capability', () => ({
  isVlmConfigured: vi.fn().mockResolvedValue(false),
}))

vi.mock('@/lib/base-knowledge/text-guard', () => ({
  isTextHeld: vi.fn(async () => false),
  copyMarkForIngest: vi.fn(async () => null),
}))
vi.mock('./repository', () => ({
  findDocumentInOrg: vi.fn(),
  findLiveDocumentByFilename: vi.fn().mockResolvedValue(null),
  findFreeDocumentName: vi.fn(),
  listProjectDocuments: vi.fn(),
  listProjectDocumentPage: vi.fn().mockResolvedValue({ rows: [], nextCursor: null }),
  listDocumentLevelPage: vi.fn().mockResolvedValue({ rows: [], nextCursor: null }),
  findProjectDocumentsByFilenames: vi.fn().mockResolvedValue([]),
  findProjectDocumentsByNames: vi.fn().mockResolvedValue([]),
  deleteShelfDocumentRow: vi.fn().mockResolvedValue(undefined),
  setDocumentDisplayNameInFolder: vi.fn().mockResolvedValue(null),
  listFailedDocumentPageInOrg: vi.fn().mockResolvedValue({ ids: [], nextCursor: null }),
  folderIsInBin: vi.fn(async () => false),
}))

vi.mock('@/lib/jobs-queue/enqueue', () => ({
  enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job-1' }),
}))
vi.mock('@/lib/jobs-queue/repository', () => ({
  findOpenJobId: vi.fn().mockResolvedValue(null),
}))

vi.mock('./revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/drawing-reviews/changes-service', () => ({
  comparedRevision: vi.fn(async () => ({ status: 'none', askAgainInSeconds: null, current: [], changes: [], unlisted: 0, pagesCut: false })),
}))
vi.mock('./sheet-revisions-repository', () => ({ listIssuedRevisionStates: vi.fn(async () => []) }))
vi.mock('@/lib/sheets/service', () => ({ countDrawingPages: vi.fn(async () => 0) }))
vi.mock('@/lib/annotations/repository', () => ({ tallyLiveMarks: vi.fn(async () => new Map()) }))
vi.mock('./reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn() }))

vi.mock('@/lib/upload-batches/settle', () => ({ onDocumentsSettled: vi.fn().mockResolvedValue(undefined) }))

vi.mock('@/lib/documents/forget', () => ({
  eraseDocument: vi.fn(async (_id: string, _org: string, deleteRow: (tx: unknown) => Promise<number>) => {
    await deleteRow({})
  }),
}))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))

vi.mock('@/lib/compliance/repository', () => ({
  isCoveredByActiveHold: vi.fn().mockResolvedValue(false),
}))

vi.mock('./revision-title-block', () => ({ keepCurrentTitleBlock: vi.fn().mockResolvedValue(undefined), olderTitleBlockOf: vi.fn().mockResolvedValue(null) }))
vi.mock('./access', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./access')>()
  return { ...actual, getAccessibleDocument: vi.fn(actual.getAccessibleDocument) }
})

import { findProjectInOrg } from '@/lib/projects/repository'
import { countDrawingPages } from '@/lib/sheets/service'
import { isCoveredByActiveHold } from '@/lib/compliance/repository'
import { eraseDocument } from '@/lib/documents/forget'
import { declareDocuments } from '@/lib/files/declaration'
import { requireProjectAccess } from '@/lib/authz/projects'
import { recordAuditEvent } from '@/lib/audit/service'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { findOpenJobId } from '@/lib/jobs-queue/repository'
import { emptyCounts, type ReindexProjectPayload, type ReingestFailedPayload } from '@/lib/jobs-queue/types'
import {
  findDocumentInOrg,
  listProjectDocumentPage,
  listDocumentLevelPage,
  findProjectDocumentsByFilenames,
  findProjectDocumentsByNames,
  findFreeDocumentName,
  deleteShelfDocumentRow,
  setDocumentDisplayNameInFolder,
  listFailedDocumentPageInOrg,
} from './repository'
import {
  DOCUMENT_WRITE_PERMISSIONS,
  getHiddenFolderIds,
  getProjectFolderAccess,
  requireFolderWrite,
  type ProjectFolderAccess,
} from '@/lib/authz/folder-access'
import { getDocumentStatus, getDocumentVisualDetails } from './document-details'
import { comparedRevision } from '@/lib/drawing-reviews/changes-service'
import { loadRevisionLinks } from './revision-links-loader'
import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'
import type { ChangeView } from '@/lib/drawing-reviews/changes-wire'
import { listIssuedRevisionStates, type IssuedRevisionState } from './sheet-revisions-repository'
import { findOpenVersion } from './version-repository'
import { deleteDocument, renameDocument } from './document-edits'
import { listDocumentsPage, probeProjectDocumentNames, resolveProjectDocumentsByName } from './document-listing'
import { reingestFailedOrgDocuments, runReingestFailedSlice, REINGEST_SLICE_DOCUMENTS } from './ingest-recovery'
import { reindexProject, runReindexSlice, REINDEX_SLICE_DOCUMENTS } from './reindex'
import { fetchGroupedSemanticHits, fetchGroupedSemanticSearch, joinHitsToFiles } from './semantic-search'
import { deleteOfficeShelfDocument } from '@/lib/office-shelf/service'
import { encodeDocumentLevelCursor } from './list-cursor'
import { reconcileDocumentStatuses, type DocumentMetadata } from './reconcile-status'
import type { DocumentListRow } from './repository'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import { makeDocument, makeLiveDocumentMatch, makeProject } from '@/test-utils/db-fixtures'
import { mayReadDocument } from './document-reader'
import type { AuthorizedSession } from '@/lib/auth/types'
import { filesDocument } from '@/lib/files/files-document.fixtures'
import { NAME_TAKEN_REASON } from '@/lib/documents/name-taken'
import { documentRoomTopic } from '@/lib/realtime/document-topic'
import { subscribe } from '@/lib/realtime/hub'

const session: AuthorizedSession = {
  userId: 'user-1',
  email: 'user@example.com',
  name: 'Test User',
  accessToken: 'test-access-token',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

const sliceState = (overrides: Partial<ReindexProjectPayload> = {}): ReindexProjectPayload => ({
  projectId: 'proj-1',
  requester: {
    userId: session.userId,
    email: session.email,
    organizationMembershipId: session.organizationMembershipId,
    role: session.role,
    permissions: session.permissions,
  },
  cursor: null,
  counts: emptyCounts(),
  ...overrides,
})

const mockFetch = vi.fn()

const declared = (id: string) => filesDocument(id, { state: 'queued' })

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch)
  if (typeof globalThis.crypto?.randomUUID !== 'function') {
    vi.stubGlobal('crypto', { ...globalThis.crypto, randomUUID: () => 'doc-uuid' })
  }
  mockFetch.mockReset()
  vi.mocked(findProjectInOrg).mockResolvedValue(makeProject())
  vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument())
  vi.mocked(requireFolderWrite).mockImplementation(async (s, projectId) => {
    await requireProjectAccess(s, projectId, DOCUMENT_WRITE_PERMISSIONS)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('listDocumentsPage', () => {
  const LEVEL = { folderId: undefined, sort: 'added', dir: 'desc', limit: 100 } as const

  it('reads one page behind the project gate and encodes the level cursor', async () => {
    const next = { sort: 'name', dir: 'asc', value: 'plan.pdf', id: '00000000-0000-4000-8000-000000000002' } as const
    vi.mocked(listDocumentLevelPage).mockResolvedValueOnce({ rows: [], nextCursor: next })
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([])
    const level = { folderId: null, sort: 'name', dir: 'asc', limit: 100 } as const

    const page = await listDocumentsPage(session, 'proj-1', { level })

    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj-1', 'project:view')
    expect(listDocumentLevelPage).toHaveBeenCalledWith(
      { kind: 'project', projectId: 'proj-1' },
      session.organizationId,
      expect.objectContaining({ level, includeArchived: undefined })
    )
    expect(page.nextCursor).toBe(encodeDocumentLevelCursor(next))
  })

  it('carries the curated metadata subset through and strips the internal metadata column', async () => {
    vi.mocked(listDocumentLevelPage).mockResolvedValue({ rows: [], nextCursor: null })
    const reconciled: Array<DocumentListRow & DocumentMetadata> = [
      {
        id: 'doc-1',
        filename: 'plan.pdf',
        projectId: 'proj-1',
        scope: 'project',
        displayName: null,
        lifecycle: 'active',
        publishedVersionId: null,
        originPath: null,
        contentHash: null,
        createdBy: 'user-1',
        screeningOutcome: null,
        screenedHash: null,
        fileSize: 1024,
        contentType: 'application/pdf',
        status: 'completed' as const,
        authoredBy: 'user',
        authoredByProducer: null,
        collectionName: 'proj_abc',
        folderId: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-02T00:00:00Z'),
        errorMessage: null,
        metadata: { ingestJobId: 'job-1' },
        summary: 'A ground-floor plan.',
        pageCount: 4,
        chunkCount: 12,
        contentTypes: ['text', 'table'],
        tags: ['Grundriss', 'Brandschutz'],
      },
    ]
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue(reconciled)

    const [row] = (await listDocumentsPage(session, 'proj-1', { level: LEVEL })).documents

    expect(row).not.toHaveProperty('metadata')
    expect(row.summary).toBe('A ground-floor plan.')
    expect(row.pageCount).toBe(4)
    expect(row.chunkCount).toBe(12)
    expect(row.contentTypes).toEqual(['text', 'table'])
    expect(row.tags).toEqual(['Grundriss', 'Brandschutz'])
  })
})

describe('probeProjectDocumentNames', () => {
  it('asks the listing gate, then the database, for the dropped names', async () => {
    const match = {
      id: 'doc-1',
      filename: 'EG.pdf',
      displayName: null,
      fileSize: 1,
      contentHash: null,
      status: 'completed',
      folderId: null,
      authoredBy: 'user' as const,
      lifecycle: 'archived' as const,
    }
    vi.mocked(findProjectDocumentsByNames).mockResolvedValueOnce([match])

    expect(await probeProjectDocumentNames(session, 'proj-1', ['EG.pdf'])).toEqual([match])
    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj-1', 'project:view')
    expect(findProjectDocumentsByNames).toHaveBeenCalledWith('proj-1', session.organizationId, ['EG.pdf'], {
      hiddenFolderIds: [],
      reader: { kind: 'reviewer' },
    })
  })

  it('reads nothing for a reader without the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new Error('forbidden'))
    await expect(probeProjectDocumentNames(session, 'proj-1', ['EG.pdf'])).rejects.toThrow('forbidden')
    expect(findProjectDocumentsByNames).not.toHaveBeenCalled()
  })
})

describe('joinHitsToFiles', () => {
  const older = {
    filename: 'plan.pdf',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    id: 'old',
    authoredBy: 'user',
    collectionName: 'c',
  }
  const newer = {
    filename: 'plan.pdf',
    createdAt: new Date('2026-02-01T00:00:00Z'),
    id: 'new',
    authoredBy: 'user',
    collectionName: 'c',
  }
  const other = {
    filename: 'permit.pdf',
    createdAt: new Date('2026-01-05T00:00:00Z'),
    id: 'permit',
    authoredBy: 'user',
    collectionName: 'c',
  }

  it('joins by filename and augments each row with snippet/page/score', () => {
    const hits = [
      {
        file_name: 'permit.pdf',
        score: 0.42,
        snippet: 'permit text',
        page_number: 3,
        collection: 'c',
      },
    ]
    const [row] = joinHitsToFiles(hits, [older, other])
    expect(row).toMatchObject({ id: 'permit', snippet: 'permit text', page: 3, score: 0.42 })
  })

  it('preserves hit order (backend guarantees score-descending)', () => {
    const hits = [
      { file_name: 'permit.pdf', score: 0.9, snippet: 'b', page_number: null, collection: 'c' },
      { file_name: 'plan.pdf', score: 0.5, snippet: 'a', page_number: 1, collection: 'c' },
    ]
    const result = joinHitsToFiles(hits, [older, other])
    expect(result.map((r) => r.id)).toEqual(['permit', 'old'])
  })

  it('joins a hit to neither row when two rows of its collection carry its name and it names no document id', () => {
    const hits = [
      { file_name: 'plan.pdf', score: 0.7, snippet: 'x', page_number: null, collection: 'c' },
    ]
    expect(joinHitsToFiles(hits, [older, newer])).toEqual([])
  })

  it('joins each hit to the row of the document id it names, two same-named rows apart', () => {
    const hits = [
      { file_name: 'plan.pdf', score: 0.9, snippet: 'aus Entwurf', page_number: 1, collection: 'c', document_id: 'old' },
      { file_name: 'plan.pdf', score: 0.6, snippet: 'aus Einreichung', page_number: 2, collection: 'c', document_id: 'new' },
    ]
    expect(joinHitsToFiles(hits, [older, newer]).map((r) => [r.id, r.snippet])).toEqual([
      ['old', 'aus Entwurf'],
      ['new', 'aus Einreichung'],
    ])
  })

  it('drops a hit whose document id has no row, rather than falling back to its name', () => {
    const hits = [
      { file_name: 'plan.pdf', score: 0.7, snippet: 'x', page_number: null, collection: 'c', document_id: 'gone' },
    ]
    expect(joinHitsToFiles(hits, [older])).toEqual([])
  })

  it('lets the user row win a collision a newer machine-authored row would take', () => {
    const userRow = { ...older, authoredBy: 'user' }
    const generated = {
      filename: 'plan.pdf',
      createdAt: new Date('2026-03-01T00:00:00Z'),
      id: 'generated',
      authoredBy: 'agent',
      collectionName: 'c',
    }
    const hits = [
      { file_name: 'plan.pdf', score: 0.7, snippet: 'x', page_number: null, collection: 'c' },
    ]
    const [row] = joinHitsToFiles(hits, [userRow, generated])
    expect(row.id).toBe('old')
  })

  it('admits only `user`, so an author value nobody has added yet stays out', () => {
    const unknownAuthor = {
      filename: 'plan.pdf',
      createdAt: new Date('2026-06-01T00:00:00Z'),
      id: 'imported',
      authoredBy: 'import',
      collectionName: 'c',
    }
    const hits = [
      { file_name: 'plan.pdf', score: 0.7, snippet: 'x', page_number: null, collection: 'c' },
    ]
    expect(joinHitsToFiles(hits, [unknownAuthor])).toEqual([])
  })

  describe('the collection is part of the identity', () => {
    const open = {
      filename: 'Protokoll.pdf',
      createdAt: new Date('2026-09-01T00:00:00Z'),
      id: 'open-root',
      authoredBy: 'user',
      collectionName: 'proj_abc',
    }
    const restricted = {
      filename: 'Protokoll.pdf',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      id: 'gf-intern',
      authoredBy: 'user',
      collectionName: 'proj_abc_rabcdef012345',
    }
    const hitIn = (collection: string, score = 0.8) => ({
      file_name: 'Protokoll.pdf',
      score,
      snippet: `aus ${collection}`,
      page_number: 1,
      collection,
    })

    it('does not hand a restricted hit to a newer same-named row of another collection', () => {
      const result = joinHitsToFiles([hitIn('proj_abc_rabcdef012345')], [restricted, open])
      expect(result.map((r) => r.id)).toEqual(['gf-intern'])
      expect(result[0].collectionName).toBe('proj_abc_rabcdef012345')
    })

    it('drops a hit whose own collection has no row, rather than falling back to the name', () => {
      expect(joinHitsToFiles([hitIn('proj_abc_rabcdef012345')], [open])).toEqual([])
    })

    it('joins the open hit to the open row when the restricted row is the newer one', () => {
      const newerRestricted = { ...restricted, createdAt: new Date('2026-10-01T00:00:00Z') }
      expect(joinHitsToFiles([hitIn('proj_abc')], [open, newerRestricted]).map((r) => r.id)).toEqual(['open-root'])
    })

    it('gives two hits on one name in two collections two rows, each its own', () => {
      const result = joinHitsToFiles([hitIn('proj_abc', 0.9), hitIn('proj_abc_rabcdef012345', 0.5)], [open, restricted])
      expect(result.map((r) => [r.id, r.snippet])).toEqual([
        ['open-root', 'aus proj_abc'],
        ['gf-intern', 'aus proj_abc_rabcdef012345'],
      ])
    })

    it('does not hand a hit naming a document of another collection to that document', () => {
      expect(joinHitsToFiles([{ ...hitIn('proj_abc'), document_id: 'gf-intern' }], [open, restricted])).toEqual([])
    })
  })
})

describe('fetchGroupedSemanticHits (one ranking across collections, ADR-0116)', () => {
  const ok = (hits: unknown[]) => new Response(JSON.stringify({ hits }), { status: 200 })
  const backendHit = (collection: string, fileName: string, score: number) => ({
    file_name: fileName,
    collection,
    score,
    snippet: 's',
    page_number: 1,
  })

  it('asks once for every collection, signed for exactly those, and numbers the ranking it gets back', async () => {
    mockFetch.mockResolvedValueOnce(ok([backendHit('proj_b', 'b.pdf', 0.4), backendHit('proj_a', 'a.pdf', 0.9)]))

    const hits = await fetchGroupedSemanticHits('org-1', ['proj_a', 'proj_b', 'proj_a'], 'Fluchttreppe', 3, 900)

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]
    expect(String(url)).toMatch(/\/v1\/collections\/search$/)
    expect(JSON.parse(init.body)).toMatchObject({
      query: 'Fluchttreppe',
      collections: ['proj_a', 'proj_b'],
      groups: 2,
      files_per_group: 3,
      snippet_max_chars: 900,
    })
    expect(hits?.map((hit) => [hit.collection, hit.rank])).toEqual([
      ['proj_b', 0],
      ['proj_a', 1],
    ])
  })

  it('passes on whether the backend left passages unread', async () => {
    for (const reached of [true, false]) {
      mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ hits: [], passage_limit_reached: reached }), { status: 200 }))
      expect(await fetchGroupedSemanticSearch('org-1', ['proj_a'], 'q', 20)).toEqual({ hits: [], passageLimitReached: reached })
    }
  })

  it('drops a hit from a collection it did not ask for', async () => {
    mockFetch.mockResolvedValueOnce(ok([backendHit('proj_other', 'x.pdf', 0.9), backendHit('proj_a', 'a.pdf', 0.5)]))
    const hits = await fetchGroupedSemanticHits('org-1', ['proj_a'], 'q', 3)
    expect(hits?.map((hit) => hit.collection)).toEqual(['proj_a'])
  })

  it('throws an upstream error, never "nothing found", when the backend refuses, fails or answers garbage', async () => {
    mockFetch.mockResolvedValueOnce(new Response('{"detail":"grouped document search failed"}', { status: 500 }))
    await expect(fetchGroupedSemanticHits('org-1', ['proj_a'], 'q', 3)).rejects.toBeInstanceOf(UpstreamError)
    mockFetch.mockRejectedValueOnce(new Error('down'))
    await expect(fetchGroupedSemanticHits('org-1', ['proj_a'], 'q', 3)).rejects.toBeInstanceOf(UpstreamError)
    mockFetch.mockResolvedValueOnce(new Response('{"nothits":1}', { status: 200 }))
    await expect(fetchGroupedSemanticHits('org-1', ['proj_a'], 'q', 3)).rejects.toBeInstanceOf(UpstreamError)
  })

  it('sends the pre-filters and the boost in the one request, and nothing when there are none', async () => {
    const boost = { facts: { federal_state: 'vienna', building_class: [4], construction_method: [], uses: [], work_type: [] }, weights: { federal_state: 4 } }
    mockFetch.mockResolvedValueOnce(ok([]))
    await fetchGroupedSemanticHits('org-1', ['proj_a'], 'q', 10, 900, { filters: { document_types: ['Bescheid'] }, boost })
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({ filters: { document_types: ['Bescheid'] }, boost })

    mockFetch.mockResolvedValueOnce(ok([]))
    await fetchGroupedSemanticHits('org-1', ['proj_a'], 'q', 10)
    const plain = JSON.parse(mockFetch.mock.calls[1][1].body)
    expect('filters' in plain || 'boost' in plain).toBe(false)
  })
})

describe('resolveProjectDocumentsByName', () => {
  it('gates on project:view, looks the names up directly, and hydrates like the listing', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    const row = {
      id: 'doc-old',
      filename: 'Bestand-1962.pdf',
      createdAt: new Date('2019-01-01T00:00:00Z'),
      status: 'completed' as const,
      collectionName: 'proj_abc',
      errorMessage: null,
      authoredBy: 'user',
      publishedVersionId: null,
    }
    vi.mocked(findProjectDocumentsByFilenames).mockResolvedValue([row] as never)
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([{ ...row, metadata: { ingestJobId: 'j' } }] as never)

    const documents = await resolveProjectDocumentsByName(session, 'proj-1', ['bestand-1962.pdf'])

    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj-1', 'project:view')
    expect(findProjectDocumentsByFilenames).toHaveBeenCalledWith('proj-1', 'org-1', ['bestand-1962.pdf'], {
      hiddenFolderIds: [],
      reader: { kind: 'reviewer' },
    })
    expect(listProjectDocumentPage).not.toHaveBeenCalled()
    expect(documents).toEqual([expect.objectContaining({ id: 'doc-old', assignees: [] })])
    expect(documents[0]).not.toHaveProperty('metadata')
  })

  it('reads nothing for a caller without access', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new ForbiddenError())
    await expect(resolveProjectDocumentsByName(session, 'proj-1', ['a.pdf'])).rejects.toBeInstanceOf(ForbiddenError)
    expect(findProjectDocumentsByFilenames).not.toHaveBeenCalled()
  })
})

describe('deleteDocument', () => {
  const projectDoc = makeDocument()

  it('404s when the document is not in the org', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)

    await expect(
      deleteDocument(session, 'missing', new Request('http://x'))
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(deleteShelfDocumentRow).not.toHaveBeenCalled()
  })

  it('hands an office shelf document to the office shelf delete, never through project access', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({
      ...projectDoc,
      projectId: null,
      scope: 'office_shelf',
    })
    const request = new Request('http://x')

    await deleteDocument(session, 'doc-1', request)

    expect(deleteOfficeShelfDocument).toHaveBeenCalledWith(session, 'doc-1', request)
    expect(requireProjectAccess).not.toHaveBeenCalled()
    expect(deleteShelfDocumentRow).not.toHaveBeenCalled()
  })

  it('rejects callers without project:edit (403) before any side effects', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new ForbiddenError())

    await expect(deleteDocument(session, 'doc-1', new Request('http://x'))).rejects.toBeInstanceOf(
      ForbiddenError
    )
    expect(deleteShelfDocumentRow).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses a delete in a folder the session may only read (ADR-0088), before any side effects', async () => {
    const { folderReadOnlyError } = await import('@/lib/authz/folder-access-rule')
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, folderId: 'folder-read-only' })
    vi.mocked(requireFolderWrite).mockRejectedValueOnce(folderReadOnlyError())

    const error = await deleteDocument(session, 'doc-1', new Request('http://x')).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ForbiddenError)
    expect((error as ForbiddenError).details).toEqual({ reason: 'folder-read-only' })
    expect(requireFolderWrite).toHaveBeenCalledWith(session, 'proj-1', ['folder-read-only'])
    expect(isCoveredByActiveHold).not.toHaveBeenCalled()
    expect(deleteShelfDocumentRow).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses a held document with a 409 before erasing anything', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    vi.mocked(isCoveredByActiveHold).mockResolvedValueOnce(true)
    mockFetch.mockClear()

    const error = await deleteDocument(session, 'doc-1', new Request('http://x')).catch(
      (e: unknown) => e
    )

    expect(error).toBeInstanceOf(ConflictError)
    expect((error as ConflictError).details).toEqual({ reason: 'legal_hold', entityType: 'document' })
    expect(isCoveredByActiveHold).toHaveBeenCalledWith('org-1', 'document', 'doc-1')
    expect(mockFetch).not.toHaveBeenCalled()
    expect(eraseDocument).not.toHaveBeenCalled()
    expect(deleteShelfDocumentRow).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('asks about the hold only after the access check', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new NotFoundError())

    await expect(deleteDocument(session, 'doc-1', new Request('http://x'))).rejects.toBeInstanceOf(
      NotFoundError
    )
    expect(isCoveredByActiveHold).not.toHaveBeenCalled()
  })

  it('erases the document, deleting its row in the erase transaction, and audits', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })

    await deleteDocument(session, 'doc-1', new Request('http://x'))

    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj-1', [
      'project:documents:write',
      'project:edit',
    ])
    expect(eraseDocument).toHaveBeenCalledWith('doc-1', 'org-1', expect.any(Function))
    expect(deleteShelfDocumentRow).toHaveBeenCalledWith('doc-1', 'org-1', { kind: 'project', projectId: 'proj-1' }, {})
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.deleted',
        organizationId: 'org-1',
        targetId: 'doc-1',
        filedIn: { projectId: projectDoc.projectId, folderId: projectDoc.folderId },
      })
    )
  })

  it('audits nothing when the erase does not delete the row', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    vi.mocked(eraseDocument).mockRejectedValueOnce(new NotFoundError())

    await expect(deleteDocument(session, 'doc-1', new Request('http://x'))).rejects.toBeInstanceOf(
      NotFoundError
    )
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('renameDocument', () => {
  const projectDoc = makeDocument()
  const request = () => new Request('http://x')

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) })
  })

  it('stores the trimmed name and declares the document again', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    mockFetch.mockClear()

    const result = await renameDocument(session, 'doc-1', '  Einreichplan.pdf  ', request())

    expect(result).toEqual({ id: 'doc-1', filename: 'plan.pdf', displayName: 'Einreichplan.pdf' })
    expect(setDocumentDisplayNameInFolder).toHaveBeenCalledWith('org-1', expect.anything(), 'doc-1', 'Einreichplan.pdf', expect.any(String))
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-1'], {})
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('tells whoever has the document open', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    const heard = vi.fn()
    const leave = subscribe(documentRoomTopic('doc-1'), heard)
    await renameDocument(session, 'doc-1', 'Einreichplan.pdf', request())
    leave()
    expect(heard.mock.calls).toEqual([[{ kind: 'name.changed' }]])
  })

  it('treats a rename back to the file name as a clear, not a stored duplicate', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({
      ...projectDoc,
      displayName: 'Einreichplan.pdf',
    })

    const result = await renameDocument(session, 'doc-1', 'plan.pdf', request())

    expect(result.displayName).toBeNull()
    expect(setDocumentDisplayNameInFolder).toHaveBeenCalledWith('org-1', expect.anything(), 'doc-1', null, expect.any(String))
  })

  it('clears the rename on null', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({
      ...projectDoc,
      displayName: 'Einreichplan.pdf',
    })

    await renameDocument(session, 'doc-1', null, request())

    expect(setDocumentDisplayNameInFolder).toHaveBeenCalledWith('org-1', expect.anything(), 'doc-1', null, expect.any(String))
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-1'], {})
  })

  it('refuses a name another document in the same folder holds (409 name_conflict), and declares nothing', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, folderId: 'folder-plans' })
    vi.mocked(setDocumentDisplayNameInFolder).mockResolvedValueOnce(
      makeLiveDocumentMatch({ id: 'doc-other', filename: 'Einreichplan.pdf', folderId: 'folder-plans' }),
    )
    vi.mocked(findFreeDocumentName).mockResolvedValueOnce('Einreichplan 2.pdf')

    await expect(renameDocument(session, 'doc-1', 'einreichplan.PDF', request())).rejects.toMatchObject({
      status: 409,
      details: {
        reason: 'name_conflict',
        name: 'einreichplan.PDF',
        folderId: 'folder-plans',
        existingDocumentId: 'doc-other',
        existingName: 'Einreichplan.pdf',
        suggestedName: 'Einreichplan 2.pdf',
      },
    })
    expect(vi.mocked(setDocumentDisplayNameInFolder).mock.calls.at(-1)).toEqual([
      'org-1',
      { folderId: 'folder-plans' },
      'doc-1',
      'einreichplan.PDF',
      'einreichplan.PDF',
    ])
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('takes the next free name when asked to keep both, its own name not counted as taken', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, folderId: 'folder-plans' })
    vi.mocked(setDocumentDisplayNameInFolder)
      .mockResolvedValueOnce(makeLiveDocumentMatch({ id: 'doc-other', filename: 'Einreichplan.pdf', folderId: 'folder-plans' }))
      .mockResolvedValueOnce(makeLiveDocumentMatch({ id: 'doc-faster', filename: 'Einreichplan 2.pdf', folderId: 'folder-plans' }))
    vi.mocked(findFreeDocumentName).mockResolvedValueOnce('Einreichplan 2.pdf').mockResolvedValueOnce('Einreichplan 3.pdf')

    await expect(renameDocument(session, 'doc-1', 'Einreichplan.pdf', request(), 'keep_both')).resolves.toMatchObject({ displayName: 'Einreichplan 3.pdf' })
    expect(findFreeDocumentName).toHaveBeenLastCalledWith('org-1', { folderId: 'folder-plans' }, 'Einreichplan.pdf', { excluding: 'doc-1' })
    expect(vi.mocked(setDocumentDisplayNameInFolder).mock.calls.at(-1)).toEqual(['org-1', { folderId: 'folder-plans' }, 'doc-1', 'Einreichplan 3.pdf', 'Einreichplan 3.pdf'])
  })

  it('tells nothing about a held document of somebody else that has the name: it is taken, and that is all', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, folderId: 'folder-plans' })
    vi.mocked(setDocumentDisplayNameInFolder).mockResolvedValueOnce(
      makeLiveDocumentMatch({ id: 'doc-held', filename: 'Einreichplan.pdf', folderId: 'folder-plans', status: 'quarantined', createdBy: 'user-other' }),
    )
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, _projectId, permission) => {
      if (permission === 'project:manage') throw new NotFoundError('Project not found')
      return { role: 'project-viewer', closed: false, readsBecauseClosed: false }
    })

    const details = await renameDocument(session, 'doc-1', 'Einreichplan.pdf', request()).catch((error: ConflictError) => error.details)

    expect(details).toStrictEqual({ reason: NAME_TAKEN_REASON })
  })

  it('asks only the document’s own folder, so a name another folder holds is free', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)

    await renameDocument(session, 'doc-1', 'Einreichplan.pdf', request())

    expect(vi.mocked(setDocumentDisplayNameInFolder).mock.calls.at(-1)?.[1]).toEqual({ folderId: null, collectionName: 'proj_abc' })
  })

  it('refuses an unusable name (400) before writing anything', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)

    await expect(
      renameDocument(session, 'doc-1', 'plans/EG.pdf', request())
    ).rejects.toBeInstanceOf(BadRequestError)
    expect(setDocumentDisplayNameInFolder).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('404s when the document is not in the org', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)

    await expect(renameDocument(session, 'missing', 'x.pdf', request())).rejects.toBeInstanceOf(
      NotFoundError
    )
    expect(setDocumentDisplayNameInFolder).not.toHaveBeenCalled()
  })

  it('rejects a caller without write access (403) before any side effect', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new ForbiddenError())

    await expect(renameDocument(session, 'doc-1', 'x.pdf', request())).rejects.toBeInstanceOf(
      ForbiddenError
    )
    expect(setDocumentDisplayNameInFolder).not.toHaveBeenCalled()
  })

  it('keeps the rename when the file service was not told: the row is the durable one', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)

    const result = await renameDocument(session, 'doc-1', 'Einreichplan.pdf', request())

    expect(result.displayName).toBe('Einreichplan.pdf')
    expect(setDocumentDisplayNameInFolder).toHaveBeenCalledWith('org-1', expect.anything(), 'doc-1', 'Einreichplan.pdf', expect.any(String))
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'document.renamed' })
    )
  })

  it('records both names in the audit trail, under the scope-correct action', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, displayName: 'Alt.pdf' })

    await renameDocument(session, 'doc-1', 'Neu.pdf', request())

    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.renamed',
        targetType: 'document',
        targetId: 'doc-1',
        filedIn: { projectId: projectDoc.projectId, folderId: projectDoc.folderId },
        metadata: expect.objectContaining({
          filename: 'plan.pdf',
          previousName: 'Alt.pdf',
          displayName: 'Neu.pdf',
        }),
      })
    )
  })

  it('renames an Archiv document too, under the Archiv action', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({
      ...projectDoc,
      projectId: null,
      scope: 'office_shelf',
      collectionName: 'archiv_org-1',
    })

    await expect(
      renameDocument({ ...session, role: 'admin', permissions: ['org:office_shelf:manage'] }, 'doc-1', 'Musterordner.pdf', request())
    ).resolves.toMatchObject({ displayName: 'Musterordner.pdf' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'office_shelf.document.renamed', filedIn: null })
    )
  })
})

describe('getDocumentStatus', () => {
  const projectDoc = makeDocument({ displayName: 'Aufsicht 1:100' })

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    vi.mocked(findDocumentInOrg).mockResolvedValue(projectDoc)
    vi.mocked(reconcileDocumentStatuses).mockImplementation(
      async (rows) => rows.map((row) => ({ ...row })) as never
    )
  })

  it('counts the pages the sheet index classes as drawings, as project-sheet-list does', async () => {
    const vectorPlan = { pages: 1, text: 1, transcribed: 0, drawings: 0, drawingsRead: 0, notRead: 0, reasons: {} }
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, coverage: vectorPlan } as never)
    vi.mocked(countDrawingPages).mockResolvedValueOnce(1)

    const status = await getDocumentStatus(session, 'doc-1')

    expect(status.coverage).toEqual({ ...vectorPlan, drawings: 1 })
    expect(countDrawingPages).toHaveBeenCalledWith(session.organizationId, projectDoc.id, expect.anything())
  })

  it('names the current Fassung as the document publishes it, else as the revision list marks it, never the open draft', async () => {
    const issued = (id: string, versionNumber: number, state: IssuedRevisionState['state']): IssuedRevisionState => ({ id, versionNumber, state })
    const rows = [issued('v3', 3, 'published'), issued('v2', 2, 'superseded'), issued('v1', 1, 'superseded')]
    const statusWith = async (publishedVersionId: string | null, issuedRows: IssuedRevisionState[]) => {
      vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, publishedVersionId })
      vi.mocked(listIssuedRevisionStates).mockResolvedValueOnce(issuedRows)
      vi.mocked(findOpenVersion).mockResolvedValueOnce({ id: 'draft-4', state: 'draft' } as never)
      return (await getDocumentStatus(session, 'doc-1')).currentRevisionId
    }

    expect(await statusWith('v3', rows)).toBe('v3')
    expect(await statusWith('v2', rows)).toBe('v2')
    expect(await statusWith(null, rows)).toBe('v3')
    expect(await statusWith(null, [])).toBeNull()
    expect(listIssuedRevisionStates).toHaveBeenCalledWith(session.organizationId, projectDoc.id)
  })

  it('says what changed as the drawing comparison found it, never the summaries’ “no change” beside seven changes', async () => {
    vi.mocked(loadRevisionLinks).mockResolvedValueOnce(
      new Map([[projectDoc.id, { supersededBy: null, supersedes: [], suggestion: null, changeSummary: { text: 'Keine inhaltliche Änderung aus den Zusammenfassungen erkennbar.', basis: 'previous' as const } }]])
    )
    const page = { id: 'cmp-1', state: 'aligned', olderDocumentId: projectDoc.id, differences: 7, leftOut: 0, declared: { lines: ['B: Wand Küche/Schlafen um 1,00 m versetzt'] } } as unknown as RevisionComparisonRow
    const change = (words: string) => ({ comparisonId: 'cmp-1', words }) as ChangeView
    vi.mocked(comparedRevision).mockResolvedValueOnce({
      status: 'compared',
      askAgainInSeconds: null,
      current: [page],
      changes: [change('Küche: 3,00, war 4,00'), change('Schlafen: 6,00, war 5,00')],
      unlisted: 0,
      pagesCut: false,
    })

    const status = await getDocumentStatus(session, 'doc-1')

    expect(status.comparison).toEqual({ status: 'compared', changes: 7, askAgainInSeconds: null })
    expect(status.revision?.changeSummary).toEqual({
      text: '- B: Wand Küche/Schlafen um 1,00 m versetzt\n- Küche: 3,00, war 4,00\n- Schlafen: 6,00, war 5,00',
      basis: 'previous',
    })
  })

  it('names the bytes it serves by their hash, so an open viewer sees a new version as new (#2183)', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...projectDoc, contentHash: 'sha256:v3' })

    await expect(getDocumentStatus(session, 'doc-1')).resolves.toHaveProperty('contentHash', 'sha256:v3')
  })

  it('carries why a held document is held, as the stored verdict says', async () => {
    await expect(getDocumentStatus(session, 'doc-1')).resolves.toHaveProperty('quarantine', null)

    vi.mocked(findDocumentInOrg).mockResolvedValue({
      ...projectDoc,
      status: 'quarantined',
      screeningOutcome: 'quarantined',
      createdBy: session.userId,
      quarantine: { reasons: [{ kind: 'passport', count: 1, pages: [4] }], checked: 'full', omitted: 2 },
    })

    await expect(getDocumentStatus(session, 'doc-1')).resolves.toHaveProperty('quarantine', {
      reasons: [{ kind: 'other', count: 1, pages: [4] }],
      checked: 'full',
      omitted: 2,
    })
  })

  describe('when the reconcile quarantines the file', () => {
    const reread = makeDocument({ status: 'pending' as const, screeningOutcome: 'clean', createdBy: 'someone-else' })

    beforeEach(() => {
      vi.mocked(requireProjectAccess).mockImplementation(async (_session, _projectId, permission) => {
        if (permission === 'project:manage') throw new NotFoundError('Project not found')
        return { role: 'project-viewer', closed: false, readsBecauseClosed: false }
      })
      vi.mocked(findDocumentInOrg).mockImplementation(async (_id, _org, reader) =>
        mayReadDocument(reread, reader) ? reread : null
      )
      vi.mocked(reconcileDocumentStatuses).mockImplementation(
        async (rows) => rows.map((row) => ({ ...row, status: 'quarantined' as const, screeningOutcome: 'quarantined' })) as never
      )
    })

    it('answers 404 to a member who did not upload it', async () => {
      await expect(getDocumentStatus(session, 'doc-1')).rejects.toBeInstanceOf(NotFoundError)
    })

    it('still answers its uploader', async () => {
      await expect(getDocumentStatus({ ...session, userId: 'someone-else' }, 'doc-1')).resolves.toMatchObject({
        status: 'quarantined' as const,
      })
    })
  })
})

describe('the authorship gate on the (collection, filename) join', () => {
  const collidingName = 'brandschutz-gutachten-2026-08-20.pdf'

  const humanDoc = makeDocument({ filename: collidingName })

  const agentDoc = makeDocument({
    id: 'doc-agent',
    filename: collidingName,
    authoredBy: 'agent',
    authoredByProducer: 'deep_research',
    authoredByRef: 'run-7',
    authoredByRefKind: 'agent_run',
    status: 'stored' as const,
  })

  const documentCalls = () =>
    mockFetch.mock.calls.filter(([url]) => String(url).includes('/v1/collections/'))

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
  })

  describe('getDocumentVisualDetails', () => {
    beforeEach(() => {
      vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    })
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it('returns no page text for a machine-authored row, and asks for none', async () => {
      vi.mocked(findDocumentInOrg).mockResolvedValue(agentDoc)

      await expect(getDocumentVisualDetails(session, 'doc-agent')).resolves.toEqual({
        id: 'doc-agent',
        details: [],
      })
      expect(documentCalls()).toHaveLength(0)
    })

    it('still fetches page text for the human document with the same filename', async () => {
      vi.mocked(findDocumentInOrg).mockResolvedValue(humanDoc)
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          details: [{ page: 3, content_type: 'drawing', text: 'Schnitt A-A' }],
        }),
      })

      const result = await getDocumentVisualDetails(session, 'doc-1')

      expect(result.details).toEqual([
        {
          page: 3,
          contentType: 'drawing',
          drawingType: '',
          scale: '',
          text: 'Schnitt A-A',
          segment: 0,
          segmentCount: 1,
          structured: null,
        },
      ])
      expect(String(documentCalls()[0]?.[0])).toBe(
        'http://backend:8000/v1/collections/proj_abc/documents/by-id/doc-1/visual-details'
      )
    })

    it.each<[string, () => Promise<unknown>]>([
      ['cannot be reached', async () => { throw new Error('connect ECONNREFUSED') }],
      ['refuses', async () => ({ ok: false, status: 500, json: async () => ({ detail: 'boom' }) })],
      ['answers something unreadable', async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('no JSON') } })],
    ])('says so when the service %s, instead of showing a file without described pages', async (_label, answer) => {
      vi.mocked(findDocumentInOrg).mockResolvedValue(humanDoc)
      mockFetch.mockImplementation(answer)

      await expect(getDocumentVisualDetails(session, 'doc-1')).rejects.toBeInstanceOf(UpstreamError)
    })
  })

  describe('reindexProject', () => {
    it('skips a machine-authored row without touching the colliding chunks', async () => {
      vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ nextCursor: null, rows: [
        {
          id: 'doc-agent',
          filename: collidingName,
          projectId: 'proj-1',
          scope: 'project',
          displayName: null,
          lifecycle: 'active',
          publishedVersionId: null,
          originPath: null,
          contentHash: null,
          createdBy: 'user-1',
          screeningOutcome: null,
          screenedHash: null,
          fileSize: 1024,
          contentType: 'application/pdf',
          status: 'stored' as const,
          authoredBy: 'agent',
          authoredByProducer: null,
          collectionName: 'proj_abc',
          folderId: null,
          createdAt: new Date('2026-08-20T00:00:00Z'),
          updatedAt: new Date('2026-08-20T00:00:00Z'),
          errorMessage: null,
          metadata: null,
        },
      ] })
      vi.mocked(findDocumentInOrg).mockResolvedValue(agentDoc)

      const result = await runReindexSlice(session, sliceState())

      expect(result.done).toBe(true)
      expect(result.payload.counts).toEqual({ queued: 0, skipped: 1, failed: 0, failedNames: [] })
      expect(documentCalls()).toHaveLength(0)
    })
  })
})

describe('reindexProject', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
  })

  it('checks the caller may rebuild the project, then queues ONE bulk job and answers with its id', async () => {
    const result = await reindexProject(session, 'proj-1')

    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj-1', ['project:documents:write', 'project:edit'])
    expect(result).toEqual({ projectId: 'proj-1', jobId: 'job-1' })
    expect(enqueueJob).toHaveBeenCalledTimes(1)
    const queued = vi.mocked(enqueueJob).mock.calls[0][0]
    expect(queued).toMatchObject({ kind: 'reindex_project', organizationId: 'org-1' })
    expect(queued.priority).toBeUndefined() // the queue's default: bulk
    expect(queued.payload).toEqual({
      projectId: 'proj-1',
      requester: {
        userId: 'user-1',
        email: 'user@example.com',
        organizationMembershipId: 'om-1',
        role: 'member',
        permissions: [],
      },
      cursor: null,
      counts: emptyCounts(),
    })
  })

  it('does not copy the access token into the job', async () => {
    await reindexProject(session, 'proj-1')

    expect(JSON.stringify(vi.mocked(enqueueJob).mock.calls[0][0])).not.toContain('test-access-token')
  })

  it('queues nothing for a caller who may not rebuild the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())

    await expect(reindexProject(session, 'proj-1')).rejects.toBeInstanceOf(NotFoundError)

    expect(enqueueJob).not.toHaveBeenCalled()
  })

  it('answers a second click with the job already doing it', async () => {
    vi.mocked(findOpenJobId).mockResolvedValueOnce('job-open')

    const result = await reindexProject(session, 'proj-1')

    expect(result).toEqual({ projectId: 'proj-1', jobId: 'job-open' })
    expect(findOpenJobId).toHaveBeenCalledWith({
      kind: 'reindex_project',
      organizationId: 'org-1',
      matching: { projectId: 'proj-1' },
    })
    expect(enqueueJob).not.toHaveBeenCalled()
  })
})

describe('runReindexSlice', () => {
  const listRow = (id: string, filename: string): DocumentListRow => ({
  projectId: 'proj-1',
  scope: 'project',
    id,
    filename,
    displayName: null,
    lifecycle: 'active',
    publishedVersionId: null,
    originPath: null,
    contentHash: null,
    createdBy: 'user-1',
    screeningOutcome: null,
    screenedHash: null,
    fileSize: 1024,
    contentType: 'application/pdf',
    status: 'completed' as const,
    authoredBy: 'user' as const,
    authoredByProducer: null,
    collectionName: 'proj_abc',
    folderId: null,
    createdAt: new Date('2026-08-20T00:00:00Z'),
    updatedAt: new Date('2026-08-20T00:00:00Z'),
    errorMessage: null,
    metadata: null,
  })

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
  })

  it('declares each document to be read again, at bulk priority so a person’s upload goes first, and removes nothing itself', async () => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({ id: 'doc-1', filename: 'plan.pdf', status: 'completed' as const })
    )
    vi.mocked(declareDocuments).mockResolvedValueOnce([declared('doc-1')])

    const result = await runReindexSlice(session, sliceState())

    expect(result.done).toBe(true)
    expect(result.payload.counts).toEqual({ queued: 1, skipped: 0, failed: 0, failedNames: [] })
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-1'], { readAgain: true, priority: 'bulk' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('declares the documents of a page in one call', async () => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf'), listRow('doc-2', 'old.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) => makeDocument({ id, filename: `${id}.pdf`, status: 'completed' as const }))
    vi.mocked(declareDocuments).mockResolvedValueOnce([declared('doc-2')])

    const result = await runReindexSlice(session, sliceState())

    expect(declareDocuments).toHaveBeenCalledTimes(1)
    expect(vi.mocked(declareDocuments).mock.calls[0][1]).toEqual(expect.arrayContaining(['doc-1', 'doc-2']))
    expect(result.payload.counts).toEqual({ queued: 1, skipped: 1, failed: 0, failedNames: [] })
  })

  it('reads a filed document the agent wrote again, and leaves one nobody filed', async () => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({
      rows: [listRow('doc-filed', 'protokoll.md'), listRow('doc-unfiled', 'notiz.md')],
      nextCursor: null,
    })
    vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) =>
      makeDocument({ id, authoredBy: 'agent', status: 'completed' as const, publishedVersionId: id === 'doc-filed' ? 'version-1' : null })
    )
    vi.mocked(declareDocuments).mockResolvedValueOnce([declared('doc-filed')])

    const result = await runReindexSlice(session, sliceState())

    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-filed'], { readAgain: true, priority: 'bulk' })
    expect(result.payload.counts).toEqual({ queued: 1, skipped: 1, failed: 0, failedNames: [] })
  })

  it('counts a document the declaration left out as skipped', async () => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({ id: 'doc-1', filename: 'plan.pdf', status: 'completed' as const })
    )
    vi.mocked(declareDocuments).mockResolvedValueOnce([])

    const result = await runReindexSlice(session, sliceState())

    expect(result.payload.counts).toEqual({ queued: 0, skipped: 1, failed: 0, failedNames: [] })
  })

  it('reports a declaration that failed by the document’s name', async () => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({ id: 'doc-1', filename: 'plan.pdf', status: 'completed' as const })
    )
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('file service down'))

    const result = await runReindexSlice(session, sliceState())

    expect(result.payload.counts).toEqual({ queued: 0, skipped: 0, failed: 1, failedNames: ['plan.pdf'] })
  })

  it.each(['pending', 'processing'] as const)('skips a row that is %s', async (status) => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({ id: 'doc-1', filename: 'plan.pdf', status })
    )

    const result = await runReindexSlice(session, sliceState())

    expect(result.payload.counts).toEqual({ queued: 0, skipped: 1, failed: 0, failedNames: [] })
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('skips a quarantined document it may see, and reports it as skipped, not queued', async () => {
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({
        id: 'doc-1',
        filename: 'plan.pdf',
        status: 'quarantined' as const,
        createdBy: session.userId,
      })
    )

    const result = await runReindexSlice(session, sliceState())

    expect(result.payload.counts).toEqual({ queued: 0, skipped: 1, failed: 0, failedNames: [] })
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('takes one page, returns the cursor to resume from, and carries the counts across slices', async () => {
    const cursor = { createdAt: '2026-08-20T00:00:00.000000', id: 'doc-1' }
    vi.mocked(listProjectDocumentPage)
      .mockResolvedValueOnce({ rows: [listRow('doc-1', 'plan.pdf')], nextCursor: cursor })
      .mockResolvedValueOnce({ rows: [listRow('doc-2', 'old.pdf')], nextCursor: null })
    vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) =>
      makeDocument({ id, filename: `${id}.pdf`, status: 'completed' as const })
    )
    vi.mocked(declareDocuments).mockImplementation(async (_organizationId, ids) => ids.map(declared))

    const first = await runReindexSlice(session, sliceState())
    expect(first.done).toBe(false)
    expect(first.payload.cursor).toEqual(cursor)
    expect(first.payload.counts.queued).toBe(1)

    const saved: ReindexProjectPayload = JSON.parse(JSON.stringify(first.payload))
    const second = await runReindexSlice(session, saved)

    expect(second.done).toBe(true)
    expect(second.payload.counts.queued).toBe(2)
    expect(listProjectDocumentPage).toHaveBeenNthCalledWith(1, 'proj-1', 'org-1', {
      reader: { kind: 'internal', why: 'ingest' },
      cursor: undefined,
      limit: REINDEX_SLICE_DOCUMENTS,
    })
    expect(listProjectDocumentPage).toHaveBeenNthCalledWith(2, 'proj-1', 'org-1', {
      reader: { kind: 'internal', why: 'ingest' },
      cursor,
      limit: REINDEX_SLICE_DOCUMENTS,
    })
  })

  it('stops, without an error, when the requester has lost access since the job was queued', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())

    const result = await runReindexSlice(session, sliceState())

    expect(result.done).toBe(true)
    expect(listProjectDocumentPage).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('lets any other failure of the access check fail the attempt', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new UpstreamError('WorkOS is down'))

    await expect(runReindexSlice(session, sliceState())).rejects.toBeInstanceOf(UpstreamError)
  })

  it('keeps the first names of failures but counts every one', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => listRow(`doc-${i}`, `plan-${i}.pdf`))
    vi.mocked(listProjectDocumentPage).mockResolvedValueOnce({ rows, nextCursor: null })
    vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) =>
      makeDocument({ id, filename: `${id}.pdf`, status: 'completed' as const })
    )
    vi.mocked(declareDocuments).mockRejectedValue(new Error('file service down'))

    const result = await runReindexSlice(session, sliceState())

    expect(result.payload.counts.failed).toBe(25)
    expect(result.payload.counts.failedNames).toHaveLength(20)
  })
})

describe('the org-wide rescan of failed ingestions', () => {
  const rescanState = (overrides: Partial<ReingestFailedPayload> = {}): ReingestFailedPayload => ({
    requester: sliceState().requester,
    cursor: null,
    counts: emptyCounts(),
    ...overrides,
  })

  describe('reingestFailedOrgDocuments', () => {
    it('queues ONE bulk job for the organization and answers with its id', async () => {
      const result = await reingestFailedOrgDocuments(session)

      expect(result).toEqual({ jobId: 'job-1' })
      expect(vi.mocked(enqueueJob).mock.calls[0][0]).toMatchObject({
        kind: 'reingest_failed',
        organizationId: 'org-1',
        payload: { cursor: null, counts: emptyCounts() },
      })
    })

    it('answers a second click with the rescan already running', async () => {
      vi.mocked(findOpenJobId).mockResolvedValueOnce('job-open')

      expect(await reingestFailedOrgDocuments(session)).toEqual({ jobId: 'job-open' })
      expect(enqueueJob).not.toHaveBeenCalled()
    })
  })

  describe('runReingestFailedSlice', () => {
    const readAgain = new Set<string>()
    const failedDoc = (id: string) =>
      makeDocument({ id, filename: `${id}.pdf`, status: readAgain.has(id) ? ('pending' as const) : ('failed' as const), authoredBy: 'user' })

    const admin: AuthorizedSession = { ...session, role: 'admin', permissions: ['org:settings:manage'] }

    beforeEach(() => {
      vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
      readAgain.clear()
      vi.mocked(declareDocuments).mockImplementation(async (_organizationId, ids) => {
        for (const id of ids) readAgain.add(id)
        return ids.map(declared)
      })
    })

    it('stops, without touching a document, when the requester no longer holds the permission the route is gated on', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)

      const result = await runReingestFailedSlice(session, rescanState()) // `session` is a plain member

      expect(result.done).toBe(true)
      expect(listFailedDocumentPageInOrg).not.toHaveBeenCalled()
      expect(declareDocuments).not.toHaveBeenCalled()
      expect(recordAuditEvent).not.toHaveBeenCalled()
    })

    it('sends a page of failed documents back with bulk priority and counts them', async () => {
      vi.mocked(listFailedDocumentPageInOrg).mockResolvedValueOnce({ ids: ['doc-1'], nextCursor: null })
      vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) => failedDoc(id))

      const result = await runReingestFailedSlice(admin, rescanState())

      expect(result.done).toBe(true)
      expect(result.payload.counts).toEqual({ queued: 1, skipped: 0, failed: 0, failedNames: [] })
      expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-1'], { readAgain: true, priority: 'bulk' })
      expect(listFailedDocumentPageInOrg).toHaveBeenCalledWith('org-1', {
        limit: REINGEST_SLICE_DOCUMENTS,
        cursor: null,
      })
    })

    it('resumes the walk from the cursor it returned, and audits only when the set is exhausted', async () => {
      const cursor = { createdAt: '2026-08-20T00:00:00.000000', id: 'doc-1' }
      vi.mocked(listFailedDocumentPageInOrg)
        .mockResolvedValueOnce({ ids: ['doc-1'], nextCursor: cursor })
        .mockResolvedValueOnce({ ids: ['doc-2'], nextCursor: null })
      vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) => failedDoc(id))

      const first = await runReingestFailedSlice(admin, rescanState())
      expect(first.done).toBe(false)
      expect(first.payload.cursor).toEqual(cursor)
      expect(recordAuditEvent).not.toHaveBeenCalled()

      const second = await runReingestFailedSlice(admin, JSON.parse(JSON.stringify(first.payload)))

      expect(second.done).toBe(true)
      expect(listFailedDocumentPageInOrg).toHaveBeenLastCalledWith('org-1', {
        limit: REINGEST_SLICE_DOCUMENTS,
        cursor,
      })
      expect(recordAuditEvent).toHaveBeenCalledTimes(1)
      expect(recordAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'org.documents.reingested',
          actor: { userId: 'user-1', email: 'user@example.com' },
          metadata: { total: 2, queued: 2, skipped: 0, failed: 0, truncated: false },
        })
      )
    })

    it('counts a row that is not retryable as skipped, never as a failure', async () => {
      vi.mocked(listFailedDocumentPageInOrg).mockResolvedValueOnce({ ids: ['doc-1', 'doc-2', 'doc-3'], nextCursor: null })
      vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) =>
        id === 'doc-1' ? failedDoc(id) : id === 'doc-2' ? makeDocument({ id, status: 'completed' as const, authoredBy: 'agent' }) : (null as never)
      )

      const result = await runReingestFailedSlice(admin, rescanState())

      expect(result.payload.counts).toEqual({ queued: 1, skipped: 2, failed: 0, failedNames: [] })
    })

    it('records the id of a document whose retry itself went wrong', async () => {
      vi.mocked(listFailedDocumentPageInOrg).mockResolvedValueOnce({ ids: ['doc-1'], nextCursor: null })
      vi.mocked(findDocumentInOrg).mockImplementation(async (id: string) => failedDoc(id))
      vi.mocked(declareDocuments).mockRejectedValue(new Error('file service down'))

      const result = await runReingestFailedSlice(admin, rescanState())

      expect(result.payload.counts).toEqual({ queued: 0, skipped: 0, failed: 1, failedNames: ['doc-1'] })
      expect(recordAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ failed: 1 }) })
      )
    })
  })
})

describe('restricted folders (ADR-0087)', () => {
  const HIDDEN = 'folder-hidden'
  const RESTRICTED_COLLECTION = 'proj_abc_r1111aaaa2222'
  const restricted: ProjectFolderAccess = {
    hiddenFolderIds: new Set([HIDDEN]),
    isVisible: (folderId) => folderId !== HIDDEN,
    collectionFor: (folderId) => (folderId === 'folder-cleared' ? RESTRICTED_COLLECTION : 'proj_abc'),
    clearedRestrictedCollections: [RESTRICTED_COLLECTION],
    levelOf: () => 'write',
    sourceFolderOf: () => null,
    anyRestricted: true,
  }

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    vi.mocked(findProjectInOrg).mockResolvedValue(makeProject({ collectionName: 'proj_abc' }))
    vi.mocked(getHiddenFolderIds).mockResolvedValue([HIDDEN])
    vi.mocked(getProjectFolderAccess).mockResolvedValue(restricted)
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([])
    mockFetch.mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ job_id: 'job-1', hits: [] }) })
  })

  it('leaves a hidden folder out of the listing, the by-name resolve and the name probe', async () => {
    await listDocumentsPage(session, 'proj-1', { level: { sort: 'added', dir: 'desc', limit: 100 } })
    await resolveProjectDocumentsByName(session, 'proj-1', ['Honorar.pdf'])
    await probeProjectDocumentNames(session, 'proj-1', ['Honorar.pdf'])

    expect(vi.mocked(listDocumentLevelPage).mock.calls[0][2]).toMatchObject({ hiddenFolderIds: [HIDDEN] })
    expect(vi.mocked(findProjectDocumentsByFilenames).mock.calls[0][3]).toEqual({ hiddenFolderIds: [HIDDEN], reader: { kind: 'reviewer' } })
    expect(vi.mocked(findProjectDocumentsByNames).mock.calls[0][3]).toEqual({ hiddenFolderIds: [HIDDEN], reader: { kind: 'reviewer' } })
  })
})
