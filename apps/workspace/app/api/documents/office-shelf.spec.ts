/**
 * @vitest-environment node
 *
 * The Archiv listing is a project's listing on another shelf (ADR-0078): the
 * same query parameters and the same wire row, so the browser maps both with one
 * function. This suite pins the two halves of that — the parameters reach the
 * service, and the row that leaves is `toDocumentWireRow`'s, field for field.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const session = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'test@grid.com',
  role: 'member',
  permissions: [] as string[],
  featureFlags: ['office-standards'] as string[] | null,
}

vi.mock('@/lib/mail-thread/document-threads', () => ({ mailThreadsOfDocuments: vi.fn(async () => new Map()) }))
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(async () => session),
}))

vi.mock('@/lib/office-shelf/service', () => ({ listOfficeShelf: vi.fn() }))
vi.mock('@/lib/base-knowledge/store/document-entries', () => ({ entryIdsForDocuments: vi.fn(async (_org: string, ids: string[]) => new Map(ids.map((id) => [id, 'work_1']))) }))
vi.mock('@/lib/documents/lifecycle', () => ({
  summarizeDocumentVersions: vi.fn().mockResolvedValue(new Map([['d1', { versionCount: 2, state: 'published' }]])),
}))

import { listOfficeShelf } from '@/lib/office-shelf/service'
import { withNearestSpelling } from '@/lib/documents/level-spelling'
import { toDocumentWireRow } from '@/lib/documents/list-projection'
import type { ListedDocument } from '@/lib/documents/shelf-listing'
import { GET } from './route'

const LISTED: ListedDocument = {
  id: 'd1',
  filename: 'norm.pdf',
  displayName: null,
  fileSize: 10,
  contentType: 'application/pdf',
  status: 'completed',
  authoredBy: 'user',
  authoredByProducer: null,
  publishedVersionId: null,
  lifecycle: 'active',
  collectionName: 'archiv_org-1',
  folderId: 'folder-1',
  originPath: 'Normen/norm.pdf',
  contentHash: 'sha256:abc',
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
  errorMessage: null,
  quarantine: null,
  assignees: [],
}

const get = (query = '') => GET(new NextRequest(`https://grid.test/api/documents?scope=office_shelf${query.replace(/^\?/, '&')}`), { params: Promise.resolve({}) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('REQUIRE_AUTH', 'true')
  session.featureFlags = ['office-standards']
  vi.mocked(listOfficeShelf).mockResolvedValue({
    documents: [LISTED],
    nextCursor: null,
    collectionName: 'archiv_org-1',
    canManage: true,
  })
})

afterEach(() => vi.unstubAllEnvs())

describe('GET /api/documents?scope=office_shelf', () => {
  it('serves the same wire row a project listing serves, field for field', async () => {
    const body = await (await get()).json()

    const expected = JSON.parse(
      JSON.stringify({ ...toDocumentWireRow(LISTED, { versionCount: 2, state: 'published' }), baseKnowledgeEntryId: 'work_1', mailThread: null, pageFacts: null }),
    )
    expect(body.documents[0]).toEqual(expected)
    expect(body.documents[0]).toMatchObject({
      folderId: 'folder-1',
      originPath: 'Normen/norm.pdf',
      authoredBy: 'user',
      lifecycle: 'active',
      versionState: 'published',
      versionCount: 2,
      contentHash: 'sha256:abc',
    })
  })

  it('marks no row as a standard while the office lacks its own standards (office-standards off)', async () => {
    session.featureFlags = []
    const body = await (await get()).json()

    expect(body.documents[0].baseKnowledgeEntryId).toBeNull()
  })

  it('forwards a level read to the service', async () => {
    await get('?folderId=root&sort=size&limit=25')

    expect(listOfficeShelf).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ level: { folderId: null, sort: 'size', dir: 'desc', limit: 25 } }),
      withNearestSpelling,
    )
  })
})
