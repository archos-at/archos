import { beforeEach, describe, expect, it, vi } from 'vitest'

const PAGE = { level: { sort: 'added', dir: 'desc', limit: 100 } } as const

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/organizations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/organizations')>()),
  canManageOfficeShelf: vi.fn(() => false),
}))
vi.mock('@/lib/s3', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/s3')>()),
  s3Client: { send: vi.fn() },
  signingS3Client: { send: vi.fn() },
  bucketAdminS3Client: { send: vi.fn() },
  bucketName: 'test-bucket',
}))
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn().mockResolvedValue('https://seaweedfs.internal/presigned'),
}))
vi.mock('./repository', () => ({
  folderIsInBin: vi.fn(async () => false),
  findDocumentInOrg: vi.fn(),
  listDocumentLevelPage: vi.fn().mockResolvedValue({ rows: [], nextCursor: null }),
  findProjectDocumentsByFilenames: vi.fn().mockResolvedValue([]),
  findProjectDocumentsByNames: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/lib/projects/repository', () => ({
  findProjectInOrg: vi.fn().mockResolvedValue({ id: 'proj-1', collectionName: 'proj_abc' }),
}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('./revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/annotations/repository', () => ({ tallyLiveMarks: vi.fn(async () => new Map()) }))
vi.mock('./reconcile-status', () => ({
  reconcileDocumentStatuses: vi.fn(async (rows: unknown[]) => rows),
  describeBackendIngestState: vi.fn(),
}))

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { Document } from '@/lib/db/schema/documents'
import { s3Client } from '@/lib/s3'
import { makeDocument } from '@/test-utils/db-fixtures'
import { mayReadDocument, memberReader, REVIEWER_READER } from './document-reader'
import {
  findDocumentInOrg,
  findProjectDocumentsByFilenames,
  findProjectDocumentsByNames,
  listDocumentLevelPage,
  type DocumentListRow,
} from './repository'
import { reconcileDocumentStatuses } from './reconcile-status'
import { deleteDocument, renameDocument } from './document-edits'
import { listDocumentsPage, probeProjectDocumentNames, resolveProjectDocumentsByName } from './document-listing'

const personOf = (userId: string, permissions: string[] = []): AuthorizedSession =>
  ({ organizationId: 'org-1', userId, email: `${userId}@example.com`, permissions }) as unknown as AuthorizedSession

const member = personOf('member-1')
const uploader = personOf('uploader-1')
const projectAdmin = personOf('admin-1')
const orgAdmin = personOf('owner-1', [ORG_PERMISSIONS.projectsAdminister])

const quarantined = (overrides: Partial<Document> = {}): Document =>
  makeDocument({
    id: 'doc-q',
    scope: 'project',
    projectId: 'proj-1',
    createdBy: 'uploader-1',
    status: 'quarantined' as const,
    errorMessage: 'quarantined:{"reasons":[{"kind":"iban"}]}',
    ...overrides,
  })

function store(row: Document): void {
  vi.mocked(findDocumentInOrg).mockImplementation(async (_id, _org, reader) => (mayReadDocument(row, reader) ? row : null))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockImplementation(async (session, _projectId, permission) => {
    if (permission === 'project:manage' && session.userId !== 'admin-1') throw new ForbiddenError()
    return { role: 'project-viewer' } as Awaited<ReturnType<typeof requireProjectAccess>>
  })
  vi.mocked(canManageOfficeShelf).mockReturnValue(false)
  vi.mocked(s3Client.send).mockResolvedValue({
    ContentLength: 64,
    Body: { transformToByteArray: async () => new TextEncoder().encode('iban;betrag\n') },
  } as never)
})

describe('the write paths on a held document', () => {
  const request = () => new Request('http://localhost/api/documents/doc-q', { method: 'DELETE' })

  beforeEach(() => {
    store(quarantined({ status: 'processing' as const, errorMessage: null, screeningOutcome: null }))
  })

  it('answers 404 to a member who would delete it', async () => {
    await expect(deleteDocument(member, 'doc-q', request())).rejects.toBeInstanceOf(NotFoundError)
    expect(s3Client.send).not.toHaveBeenCalled()
  })

  it('answers 404 to a member who would rename it', async () => {
    await expect(renameDocument(member, 'doc-q', 'Umbenannt.pdf', request())).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('the project listing and a quarantined document', () => {
  const readerOf = (call: number): unknown => vi.mocked(listDocumentLevelPage).mock.calls[call][2]?.reader

  it('keeps a member to the held files they uploaded themselves', async () => {
    await listDocumentsPage(member, 'proj-1', PAGE)
    await listDocumentsPage(uploader, 'proj-1', PAGE)

    expect(readerOf(0)).toEqual(memberReader('member-1'))
    expect(readerOf(1)).toEqual(memberReader('uploader-1'))
  })

  it('lists every held file to a reviewer', async () => {
    await listDocumentsPage(projectAdmin, 'proj-1', PAGE)
    await listDocumentsPage(orgAdmin, 'proj-1', PAGE)

    expect(readerOf(0)).toEqual(REVIEWER_READER)
    expect(readerOf(1)).toEqual(REVIEWER_READER)
  })

  it('narrows the by-name resolve the same way', async () => {
    await resolveProjectDocumentsByName(member, 'proj-1', ['konten.csv'])
    expect(vi.mocked(findProjectDocumentsByFilenames).mock.calls[0][3]).toMatchObject({ reader: memberReader('member-1') })
  })

  it('narrows the name probe the same way', async () => {
    await probeProjectDocumentNames(member, 'proj-1', ['konten.csv'])
    await probeProjectDocumentNames(projectAdmin, 'proj-1', ['konten.csv'])
    expect(vi.mocked(findProjectDocumentsByNames).mock.calls[0][3]).toMatchObject({ reader: memberReader('member-1') })
    expect(vi.mocked(findProjectDocumentsByNames).mock.calls[1][3]).toMatchObject({ reader: REVIEWER_READER })
  })
})

describe('a verdict that lands during the listing', () => {
  const pendingRow = (id: string, createdBy: string): DocumentListRow => ({
    id,
    filename: `${id}.pdf`,
    projectId: 'proj-1',
    scope: 'project',
    displayName: null,
    fileSize: 64,
    contentType: 'application/pdf',
    status: 'pending' as const,
    authoredBy: 'user',
    authoredByProducer: null,
    publishedVersionId: null,
    lifecycle: 'active',
    collectionName: 'proj_abc',
    folderId: null,
    originPath: null,
    contentHash: null,
    createdBy,
    screeningOutcome: 'clean',
    screenedHash: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    errorMessage: null,
    metadata: null,
  })

  beforeEach(() => {
    vi.mocked(listDocumentLevelPage).mockResolvedValue({
      rows: [pendingRow('mine', 'member-1'), pendingRow('theirs', 'uploader-1')],
      nextCursor: null,
    })
    vi.mocked(reconcileDocumentStatuses).mockImplementation(async (rows) =>
      rows.map((row) => ({ ...row, status: 'quarantined' as const, screeningOutcome: 'quarantined' }))
    )
  })

  it("leaves somebody else's out for a member, and keeps their own", async () => {
    const { documents } = await listDocumentsPage(member, 'proj-1', PAGE)
    expect(documents.map((doc) => doc.id)).toEqual(['mine'])
    expect(documents[0]).not.toHaveProperty('createdBy')
  })

  it('keeps both for a reviewer', async () => {
    const { documents } = await listDocumentsPage(projectAdmin, 'proj-1', PAGE)
    expect(documents.map((doc) => doc.id)).toEqual(['mine', 'theirs'])
  })
})
