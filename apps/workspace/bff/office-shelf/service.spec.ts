import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ upload: vi.fn(), copy: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/documents/version-effects', () => ({ runEffects: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/documents/forget', () => ({
  forgetDocumentOrKeepRow: vi.fn().mockResolvedValue(undefined),
  forgetLearnedFacts: vi.fn().mockResolvedValue(true),
}))

vi.mock('@/lib/documents/version-repository', () => ({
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
  nextVersionNumber: vi.fn().mockResolvedValue(2),
  compareAndSwapVersionState: vi.fn().mockResolvedValue(null),
  promoteVersionToPublished: vi.fn().mockResolvedValue(null),
  setDocumentLifecycle: vi.fn(),
}))

vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: vi.fn().mockResolvedValue(undefined),
  getStorageQuotaBytes: vi.fn().mockResolvedValue(50_000),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))

vi.mock('@/lib/authz/organizations', () => ({
  canManageOfficeShelf: vi.fn(),
}))

vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn(async () => ({ displayName: null, defaultLocale: 'de', settings: {} })),
  writeDedicatedOrgSetting: vi.fn(),
}))
vi.mock('@/lib/audit/service', () => ({
  recordAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/documents/upload-type', () => ({ assertUploadTypeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/documents/reconcile-status', () => ({
  reconcileDocumentStatuses: vi.fn(),
}))
vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn(async () => new Map()) }))
vi.mock('@/lib/annotations/repository', () => ({ tallyLiveMarks: vi.fn(async () => new Map()) }))

vi.mock('@/lib/documents/repository', () => ({
  folderIsInBin: vi.fn(async () => false),
  findLiveDocumentByFilename: vi.fn().mockResolvedValue(null),
  findFolderPathInOfficeShelf: vi.fn().mockResolvedValue(null),
  findDocumentInOrg: vi.fn(async (id: string) =>
    (await import('@/test-utils/db-fixtures')).makeDocument({ id, projectId: null, scope: 'office_shelf' }),
  ),
  findFreeDocumentName: vi.fn(),
  insertDocument: vi.fn().mockResolvedValue(undefined),
  replaceDocumentFile: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/compliance/repository', () => ({
  isCoveredByActiveHold: vi.fn().mockResolvedValue(false),
}))

vi.mock('@/lib/documents/shelf-folders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/documents/shelf-folders')>()),
  listShelfFolders: vi.fn(),
}))

vi.mock('@/lib/documents/revision-candidates-repository', () => ({ findRevisionSeriesRows: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/documents/revision-title-block', () => ({ keepCurrentTitleBlock: vi.fn(async () => undefined), olderTitleBlockOf: vi.fn(async () => null) }))

vi.mock('./repository', () => ({
  listOfficeShelfDocumentLevel: vi.fn(),
  findOfficeShelfDocumentsByFilenames: vi.fn(),
  findOfficeShelfDocumentsByNames: vi.fn().mockResolvedValue([]),
  findOfficeShelfDocument: vi.fn(),
  deleteOfficeShelfDocument: vi.fn().mockResolvedValue(undefined),
}))

import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { assertUploadTypeAllowed } from '@/lib/documents/upload-type'
import { reconcileDocumentStatuses } from '@/lib/documents/reconcile-status'
import { recordAuditEvent } from '@/lib/audit/service'
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import { isCoveredByActiveHold } from '@/lib/compliance/repository'
import { forgetDocumentOrKeepRow, forgetLearnedFacts } from '@/lib/documents/forget'
import { declareDocuments } from '@/lib/files/declaration'
import {
  findDocumentInOrg,
  findFolderPathInOfficeShelf,
  findLiveDocumentByFilename,
  insertDocument,
  replaceDocumentFile,
} from '@/lib/documents/repository'
import { LiveFilenameTakenError, ReplacedDocumentGoneError } from '@/lib/documents/unique-conflicts'
import {
  listOfficeShelfDocumentLevel,
  findOfficeShelfDocument,
  findOfficeShelfDocumentsByFilenames,
  findOfficeShelfDocumentsByNames,
  deleteOfficeShelfDocument as deleteOfficeShelfDocumentRow,
} from './repository'
import { listShelfFolders, type FolderRow } from '@/lib/documents/shelf-folders'
import { findRevisionSeriesRows } from '@/lib/documents/revision-candidates-repository'

const LEVEL = { folderId: undefined, sort: 'added', dir: 'desc', limit: 100 } as const
import {
  assertMoveKeepsOutOfStandards,
  listOfficeShelf,
  uploadOfficeShelfDocument,
  deleteOfficeShelfDocument,
  probeOfficeShelfDocumentNames,
  probeOfficeShelfRevisionCandidates,
  resolveOfficeShelfDocumentsByName,
} from './service'
import { makeDocument, makeLiveDocumentMatch } from '@/test-utils/db-fixtures'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentMetadata, ReconcilableDocument } from '@/lib/documents/reconcile-status'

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

const SHA = 'ab'.repeat(32)

const makeFile = (name = 'plan.pdf') => new File([new Uint8Array(8)], name, { type: 'application/pdf' })

const storedIds = (): string[] => files.upload.mock.calls.map(([, fileId]) => fileId as string)

const request = new Request('http://localhost/api/office-shelf/documents/upload')

beforeEach(() => {
  files.upload.mockImplementation(async (_organizationId: string, id: string, sent: { home: string; contentType: string }) => ({
    id,
    home: sent.home,
    media: sent.contentType,
    size: 8,
    sha256: SHA,
    created: '2026-12-08T00:00:00Z',
  }))
  files.forgetFile.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('listOfficeShelf', () => {
  it('returns the org archive collection name and the caller manage flag', async () => {
    vi.mocked(listOfficeShelfDocumentLevel).mockResolvedValue({ rows: [], nextCursor: null })
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([])
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)

    const result = await listOfficeShelf(session, { level: LEVEL })

    expect(result.collectionName).toBe('archiv_org-1')
    expect(result.canManage).toBe(true)
    expect(listOfficeShelfDocumentLevel).toHaveBeenCalledWith('org-1', { level: LEVEL, hiddenFolderIds: [], reader: { kind: 'reviewer' } })
    expect(result.nextCursor).toBeNull()
  })

  it('narrows again after the reconcile turns a row quarantined (ADR-0086)', async () => {
    const row = (id: string, createdBy: string) =>
      ({ id, filename: `${id}.pdf`, status: 'pending', createdBy, metadata: null }) as never
    vi.mocked(listOfficeShelfDocumentLevel).mockResolvedValue({ rows: [row('mine', 'user-1'), row('theirs', 'user-2')], nextCursor: null })
    vi.mocked(reconcileDocumentStatuses).mockImplementation(async (rows) =>
      rows.map((r) => ({ ...r, status: 'quarantined' }))
    )
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)

    const result = await listOfficeShelf(session, { level: LEVEL })

    expect(result.documents.map((doc) => doc.id)).toEqual(['mine'])
  })

  it('strips the internal metadata jsonb from every returned row', async () => {
    vi.mocked(listOfficeShelfDocumentLevel).mockResolvedValue({ rows: [], nextCursor: null })
    const reconciled: Array<ReconcilableDocument & DocumentMetadata> = [
      {
        id: 'd1',
        filename: 'a.pdf',
        status: 'completed',
        collectionName: 'archiv_org-1',
        authoredBy: 'user',
        authoredByProducer: null,
        publishedVersionId: null,
        errorMessage: null,
        metadata: { ingestJobId: 'secret' },
        summary: 's',
      },
    ]
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue(reconciled)
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)

    const result = await listOfficeShelf(session, { level: LEVEL })

    expect(result.canManage).toBe(false)
    expect(result.documents[0]).not.toHaveProperty('metadata')
    expect(result.documents[0]).toMatchObject({ id: 'd1', summary: 's' })
  })

  it('passes the lifecycle and author filters to the shelf listing', async () => {
    vi.mocked(listOfficeShelfDocumentLevel).mockResolvedValue({ rows: [], nextCursor: null })
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([])
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)

    await listOfficeShelf(session, { includeArchived: true, authoredBy: 'agent', level: LEVEL })

    expect(listOfficeShelfDocumentLevel).toHaveBeenCalledWith('org-1', {
      includeArchived: true,
      authoredBy: 'agent',
      level: LEVEL,
      hiddenFolderIds: [],
      reader: { kind: 'member', userId: 'user-1' },
    })
  })
})

describe('resolveOfficeShelfDocumentsByName', () => {
  it('looks the names up directly and hydrates them like the listing', async () => {
    const row = {
      id: 'd9',
      filename: 'Alt.pdf',
      createdAt: new Date('2019-01-01T00:00:00Z'),
      status: 'completed',
      collectionName: 'archiv_org-1',
      errorMessage: null,
      authoredBy: 'user',
      publishedVersionId: null,
    }
    vi.mocked(findOfficeShelfDocumentsByFilenames).mockResolvedValue([row] as never)
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([{ ...row, metadata: {} }] as never)

    vi.mocked(canManageOfficeShelf).mockReturnValue(false)
    const documents = await resolveOfficeShelfDocumentsByName(session, ['alt.pdf'])

    expect(findOfficeShelfDocumentsByFilenames).toHaveBeenCalledWith('org-1', ['alt.pdf'], { reader: { kind: 'member', userId: 'user-1' } })
    expect(listOfficeShelfDocumentLevel).not.toHaveBeenCalled()
    expect(documents.map((doc) => doc.id)).toEqual(['d9'])
    expect(documents[0]).not.toHaveProperty('metadata')
  })
})

describe('uploadOfficeShelfDocument', () => {
  it('rejects callers without org:office_shelf:manage (403)', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)

    await expect(uploadOfficeShelfDocument(session, makeFile(), request, { onConflict: 'replace' })).rejects.toBeInstanceOf(ForbiddenError)
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
    expect(assertUploadTypeAllowed).not.toHaveBeenCalled()
  })

  it('stores the bytes in the home of the office, writes the row, declares the document and audits', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)

    const result = await uploadOfficeShelfDocument(session, makeFile(), request, { onConflict: 'replace' })

    expect(assertUploadTypeAllowed).toHaveBeenCalledWith(session, 'plan.pdf')
    expect(files.upload).toHaveBeenCalledWith('org-1', storedIds()[0], expect.objectContaining({ home: 'office', limit: 50_000 }))
    expect(insertDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        scope: 'office_shelf',
        projectId: null,
        collectionName: 'archiv_org-1',
        fileId: storedIds()[0],
        contentHash: `sha256:${SHA}`,
      }),
    )
    expect(declareDocuments).toHaveBeenCalledWith('org-1', [result.documentId])
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'office_shelf.document.uploaded', organizationId: 'org-1' }),
    )
    expect(result).toEqual({ documentId: result.documentId, status: 'uploaded', filename: 'plan.pdf' })
  })

  describe('into a folder', () => {
    beforeEach(() => {
      vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    })

    it('files the document in an Archiv folder, with the path it came from', async () => {
      vi.mocked(findFolderPathInOfficeShelf).mockResolvedValueOnce('Normen/Brandschutz')

      await uploadOfficeShelfDocument(session, makeFile(), request, {
        onConflict: 'replace',
        folderId: 'folder-1',
        originPath: 'Normen/Brandschutz/plan.pdf',
      })

      expect(findFolderPathInOfficeShelf).toHaveBeenCalledWith('folder-1', 'org-1')
      expect(insertDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: 'office_shelf',
          projectId: null,
          folderId: 'folder-1',
          originPath: 'Normen/Brandschutz/plan.pdf',
        }),
      )
    })

    it('is a 404 for a folder that is not on this organization\u2019s Archiv shelf', async () => {
      await expect(
        uploadOfficeShelfDocument(session, makeFile(), request, { onConflict: 'replace', folderId: 'folder-elsewhere' }),
      ).rejects.toBeInstanceOf(NotFoundError)
      expect(insertDocument).not.toHaveBeenCalled()
      expect(files.upload).not.toHaveBeenCalled()
    })

    it('files the same name in a different folder as a document of its own, and leaves the other where it is', async () => {
      vi.mocked(findFolderPathInOfficeShelf).mockResolvedValueOnce('Pläne')
      const atRoot = makeLiveDocumentMatch({ id: 'archiv-doc-1', folderId: null, status: 'ready' })
      vi.mocked(findLiveDocumentByFilename).mockImplementation(async (_org, place) => (place.folderId === null ? atRoot : null))

      const result = await uploadOfficeShelfDocument(session, makeFile(), request, { onConflict: 'replace', folderId: 'folder-2' })

      expect(vi.mocked(findLiveDocumentByFilename).mock.calls.at(-1)?.[1]).toEqual({
        folderId: 'folder-2',
        collectionName: 'archiv_org-1',
      })
      expect(result.documentId).not.toBe('archiv-doc-1')
      expect(replaceDocumentFile).not.toHaveBeenCalled()
      expect(insertDocument).toHaveBeenCalledWith(expect.objectContaining({ folderId: 'folder-2' }))
    })

    it('does nothing when the same bytes are already filed where this upload would file them', async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue(makeLiveDocumentMatch({
        filename: 'plan.pdf',
        id: 'archiv-doc-1',
        fileSize: 8,
        contentHash: `sha256:${SHA}`,
        folderId: null,
        status: 'completed',
      }))

      const result = await uploadOfficeShelfDocument(session, makeFile(), request, { onConflict: 'replace' })

      expect(result).toMatchObject({ documentId: 'archiv-doc-1', unchanged: true })
      expect(files.forgetFile).toHaveBeenCalledWith('org-1', storedIds()[0])
      expect(replaceDocumentFile).not.toHaveBeenCalled()
      expect(declareDocuments).not.toHaveBeenCalled()
      expect(recordAuditEvent).not.toHaveBeenCalled()
    })
  })
})

describe('deleteOfficeShelfDocument', () => {
  it('rejects callers without org:office_shelf:manage (403)', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)

    await expect(deleteOfficeShelfDocument(session, 'd1', request)).rejects.toBeInstanceOf(ForbiddenError)
    expect(deleteOfficeShelfDocumentRow).not.toHaveBeenCalled()
  })

  it('404s when the document is not in the org archive', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(null)

    await expect(deleteOfficeShelfDocument(session, 'missing', request)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('forgets the document in the file service, then deletes the row, then drops what was learned, and audits', async () => {
    const doc = makeDocument({ id: 'd1', scope: 'office_shelf', projectId: null, collectionName: 'archiv_org-1' })
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(doc)
    const order: string[] = []
    vi.mocked(forgetDocumentOrKeepRow).mockImplementationOnce(async () => {
      order.push('files')
    })
    vi.mocked(deleteOfficeShelfDocumentRow).mockImplementationOnce(async () => {
      order.push('row')
    })
    vi.mocked(forgetLearnedFacts).mockImplementationOnce(async () => {
      order.push('learned')
      return true
    })

    const removal = await deleteOfficeShelfDocument(session, 'd1', request)

    expect(forgetDocumentOrKeepRow).toHaveBeenCalledWith('d1', 'org-1')
    expect(deleteOfficeShelfDocumentRow).toHaveBeenCalledWith('d1', 'org-1')
    expect(forgetLearnedFacts).toHaveBeenCalledWith(doc)
    expect(order).toEqual(['files', 'row', 'learned'])
    expect(removal).toEqual({ database: 'removed', search: 'removed', objects: 'removed' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'office_shelf.document.deleted' }),
    )
  })

  it('says so when what was learned from the document could not be dropped, and still deletes it', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(makeDocument({ id: 'd1', scope: 'office_shelf', projectId: null }))
    vi.mocked(forgetLearnedFacts).mockResolvedValueOnce(false)

    const removal = await deleteOfficeShelfDocument(session, 'd1', request)

    expect(removal.search).toBe('failed')
    expect(deleteOfficeShelfDocumentRow).toHaveBeenCalledWith('d1', 'org-1')
  })

  it('refuses a held document with a 409 before forgetting anything', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(makeDocument({ id: 'd1', scope: 'office_shelf', projectId: null }))
    vi.mocked(isCoveredByActiveHold).mockResolvedValueOnce(true)

    const error = await deleteOfficeShelfDocument(session, 'd1', request).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ConflictError)
    expect((error as ConflictError).details).toEqual({ reason: 'legal_hold', entityType: 'document' })
    expect(isCoveredByActiveHold).toHaveBeenCalledWith('org-1', 'document', 'd1')
    expect(forgetDocumentOrKeepRow).not.toHaveBeenCalled()
    expect(deleteOfficeShelfDocumentRow).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'office_shelf.document.deleted' }),
    )
  })

  it('keeps the row when the file service does not confirm it forgot the document', async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(makeDocument({ id: 'd1', scope: 'office_shelf', projectId: null }))
    vi.mocked(forgetDocumentOrKeepRow).mockRejectedValueOnce(new UpstreamError('nope'))

    await expect(deleteOfficeShelfDocument(session, 'd1', request)).rejects.toBeInstanceOf(UpstreamError)

    expect(deleteOfficeShelfDocumentRow).not.toHaveBeenCalled()
    expect(forgetLearnedFacts).not.toHaveBeenCalled()
  })

  it('replaces an Archiv document of the same name instead of ghosting it', async () => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValue(makeLiveDocumentMatch({
      filename: 'norm.pdf',
      id: 'archiv-doc-1',
      fileSize: 500,
      contentHash: null,
      folderId: null,
      status: 'ready',
    }))

    vi.mocked(canManageOfficeShelf).mockReturnValue(true)

    const result = await uploadOfficeShelfDocument(session, makeFile('norm.pdf'), request, { onConflict: 'replace' })

    expect(result.documentId).toBe('archiv-doc-1')
    expect(insertDocument).not.toHaveBeenCalled()
    expect(replaceDocumentFile).toHaveBeenCalledWith('org-1', 'archiv-doc-1', expect.objectContaining({ fileId: storedIds()[0] }))
  })

  it('files a re-upload whose document was just deleted as a first upload', async () => {
    vi.mocked(findLiveDocumentByFilename)
      .mockResolvedValueOnce(makeLiveDocumentMatch({
        filename: 'norm.pdf',
        id: 'archiv-deleted',
        fileSize: 500,
        contentHash: null,
        folderId: null,
        status: 'ready',
      }))
      .mockResolvedValueOnce(null)
    vi.mocked(replaceDocumentFile).mockRejectedValueOnce(new ReplacedDocumentGoneError('archiv-deleted'))
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)

    const result = await uploadOfficeShelfDocument(session, makeFile('norm.pdf'), request, { onConflict: 'replace' })

    const inserted = vi.mocked(insertDocument).mock.calls.at(-1)?.[0]
    expect(inserted).toMatchObject({ scope: 'office_shelf', filename: 'norm.pdf' })
    expect(result.documentId).not.toBe('archiv-deleted')
    expect(result.documentId).toBe(inserted?.id)
  })

  it('answers 409 and declares nothing when the document is deleted before its version is recorded', async () => {
    vi.mocked(findDocumentInOrg)
      .mockResolvedValueOnce(makeDocument({ id: 'archiv-doc-1', projectId: null, scope: 'office_shelf' }))
      .mockResolvedValueOnce(null)
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)

    await expect(uploadOfficeShelfDocument(session, makeFile('norm.pdf'), request, { onConflict: 'replace' })).rejects.toMatchObject({
      status: 409,
      details: { reason: 'deleted_during_upload' },
    })
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('makes the loser of two concurrent first uploads a new version of the winner', async () => {
    const winner = makeLiveDocumentMatch({
      filename: 'norm.pdf',
      id: 'archiv-winner',
      fileSize: 500,
      contentHash: null,
      folderId: null,
      status: 'uploaded',
    })
    vi.mocked(findLiveDocumentByFilename).mockResolvedValueOnce(null).mockResolvedValueOnce(winner)
    vi.mocked(insertDocument).mockRejectedValueOnce(new LiveFilenameTakenError('norm.pdf'))
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)

    const result = await uploadOfficeShelfDocument(session, makeFile('norm.pdf'), request, { onConflict: 'replace' })

    expect(result.documentId).toBe('archiv-winner')
    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(replaceDocumentFile).toHaveBeenCalledWith('org-1', 'archiv-winner', expect.objectContaining({ fileId: storedIds()[0] }))
    expect(files.forgetFile).not.toHaveBeenCalled()
  })
})

describe('probeOfficeShelfDocumentNames and a quarantined file', () => {
  it("keeps a member to their own, and a curator to every one", async () => {
    vi.mocked(canManageOfficeShelf).mockReturnValue(false)
    await probeOfficeShelfDocumentNames(session, ['Honorar.pdf'])
    expect(findOfficeShelfDocumentsByNames).toHaveBeenLastCalledWith('org-1', ['Honorar.pdf'], { hiddenFolderIds: [], reader: { kind: 'member', userId: 'user-1' } })

    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    await probeOfficeShelfDocumentNames(session, ['Honorar.pdf'])
    expect(vi.mocked(findOfficeShelfDocumentsByNames).mock.lastCall?.[2]).toEqual({ hiddenFolderIds: [], reader: { kind: 'reviewer' } })
  })
})

describe('the Ordner, once the office keeps its own standards (office-standards on)', () => {
  const standardsOn: AuthorizedSession = { ...session, featureFlags: ['office-standards'] }
  const folder = (id: string, path: string): FolderRow => ({
    id,
    projectId: null,
    parentId: null,
    name: path.split('/').at(-1) ?? path,
    path,
    description: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
  })
  const STANDARDS_TREE = ['folder-standards', 'folder-fire']

  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    vi.mocked(listShelfFolders).mockResolvedValue([
      folder('folder-plans', 'Pläne'),
      folder('folder-standards', 'Grundlagen des Büros'),
      folder('folder-fire', 'Grundlagen des Büros/Brandschutz'),
      folder('folder-lookalike', 'Pläne/Grundlagen des Büros'),
    ])
    vi.mocked(listOfficeShelfDocumentLevel).mockResolvedValue({ rows: [], nextCursor: null })
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([])
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
  })

  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ['the whole shelf, which the brief, its tally and the filter menu read', LEVEL],
    ['a search across all folders', { ...LEVEL, q: 'Brandschutz', states: ['readable'] }],
    ['a standards folder asked for by id', { ...LEVEL, folderId: 'folder-fire' }],
  ] as const)('lists %s without the standards tree', async (_read, level) => {
    await listOfficeShelf(standardsOn, { level })

    expect(listOfficeShelfDocumentLevel).toHaveBeenCalledWith('org-1', {
      level,
      hiddenFolderIds: STANDARDS_TREE,
      reader: { kind: 'reviewer' },
    })
  })

  it('lists the standards tree too for a reader of the whole shelf that asks for it', async () => {
    await listOfficeShelf(standardsOn, { level: LEVEL, includeStandards: true })

    expect(listOfficeShelfDocumentLevel).toHaveBeenCalledWith('org-1', { level: LEVEL, hiddenFolderIds: [], reader: { kind: 'reviewer' } })
  })

  it('keeps the whole shelf in the Ordner while the office has no standards of its own', async () => {
    await listOfficeShelf(session, { level: LEVEL })

    expect(listShelfFolders).not.toHaveBeenCalled()
    expect(listOfficeShelfDocumentLevel).toHaveBeenCalledWith('org-1', { level: LEVEL, hiddenFolderIds: [], reader: { kind: 'reviewer' } })
  })

  it('matches an upload’s name against the Ordner only', async () => {
    await probeOfficeShelfDocumentNames(standardsOn, ['Brandschutz-Richtlinie.pdf'])

    expect(findOfficeShelfDocumentsByNames).toHaveBeenLastCalledWith('org-1', ['Brandschutz-Richtlinie.pdf'], {
      hiddenFolderIds: STANDARDS_TREE,
      reader: { kind: 'reviewer' },
    })
  })

  it('offers an upload as a new version only of a document in the Ordner', async () => {
    await probeOfficeShelfRevisionCandidates(standardsOn, ['Brandschutz-Richtlinie_v2.pdf'])

    expect(findRevisionSeriesRows).toHaveBeenCalledWith({ kind: 'office_shelf' }, 'org-1', ['brandschutz'], {
      hiddenFolderIds: STANDARDS_TREE,
      reader: { kind: 'reviewer' },
    })
  })

  it('offers the whole shelf as revision candidates while the office has no standards of its own', async () => {
    await probeOfficeShelfRevisionCandidates(session, ['Brandschutz-Richtlinie_v2.pdf'])

    expect(findRevisionSeriesRows).toHaveBeenCalledWith({ kind: 'office_shelf' }, 'org-1', ['brandschutz'], {
      hiddenFolderIds: [],
      reader: { kind: 'reviewer' },
    })
  })

  describe('an upload named like a document under the standards tree', () => {
    const norm = makeLiveDocumentMatch({
      filename: 'Brandschutz-Richtlinie.pdf',
      id: 'norm-1',
      fileSize: 8,
      contentHash: null,
      folderId: 'folder-fire',
      status: 'ready',
    })

    afterEach(() => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue(null)
    })

    const holding = (...names: string[]) =>
      vi.mocked(findLiveDocumentByFilename).mockImplementation(async (_org, place, filename) =>
        place.folderId === norm.folderId && names.includes(filename) ? { ...norm, filename } : null,
      )
    const storedName = () => vi.mocked(insertDocument).mock.calls[0]?.[0].filename

    it('never replaces a norm by its name, even filed into its own folder: it takes the next free numbered name', async () => {
      vi.mocked(findFolderPathInOfficeShelf).mockResolvedValueOnce('Grundlagen des Büros/Brandschutz')
      holding('Brandschutz-Richtlinie.pdf', 'Brandschutz-Richtlinie (2).pdf')

      const result = await uploadOfficeShelfDocument(standardsOn, makeFile('Brandschutz-Richtlinie.pdf'), request, { onConflict: 'replace', folderId: 'folder-fire' })

      expect(result.documentId).not.toBe('norm-1')
      expect(storedName()).toBe('Brandschutz-Richtlinie (3).pdf')
      expect(replaceDocumentFile).not.toHaveBeenCalled()
    })

    it('skips, rather than numbers, a file its folder in the standards tree holds when the person said skip', async () => {
      vi.mocked(findFolderPathInOfficeShelf).mockResolvedValueOnce('Grundlagen des Büros/Brandschutz')
      holding('Brandschutz-Richtlinie.pdf')

      const result = await uploadOfficeShelfDocument(standardsOn, makeFile('Brandschutz-Richtlinie.pdf'), request, { onConflict: 'skip', folderId: 'folder-fire' })

      expect(result).toMatchObject({ skipped: true, existingDocumentId: 'norm-1' })
      expect(insertDocument).not.toHaveBeenCalled()
      expect(replaceDocumentFile).not.toHaveBeenCalled()
    })
  })

  describe('a new Fassung named by revisionOf', () => {
    const NORM_ID = '00000000-0000-4000-8000-0000000000aa'
    const PLAN_ID = '00000000-0000-4000-8000-0000000000bb'
    beforeEach(() => {
      vi.mocked(findOfficeShelfDocument).mockImplementation(async (id: string) =>
        makeDocument({ id, projectId: null, scope: 'office_shelf', folderId: id === NORM_ID ? 'folder-fire' : 'folder-plans' }),
      )
    })

    it('is refused in the Ordner when it names a norm, and nothing is stored', async () => {
      vi.mocked(findFolderPathInOfficeShelf).mockResolvedValueOnce('Pläne')

      const refusal = uploadOfficeShelfDocument(standardsOn, makeFile('Brandschutz-Richtlinie_v2.pdf'), request, { onConflict: 'replace', folderId: 'folder-plans', revisionOf: NORM_ID })

      await expect(refusal).rejects.toBeInstanceOf(UnprocessableError)
      expect(files.upload).not.toHaveBeenCalled()
      expect(insertDocument).not.toHaveBeenCalled()
    })

    it('is refused under the standards tree when it names an Ordner file', async () => {
      await expect(
        uploadOfficeShelfDocument(standardsOn, makeFile('Brandschutz-Richtlinie.pdf'), request, { onConflict: 'replace', folderId: 'folder-fire', revisionOf: PLAN_ID }),
      ).rejects.toBeInstanceOf(UnprocessableError)
      expect(insertDocument).not.toHaveBeenCalled()
    })

    it('is left to the upload when both lie in the Ordner, or the office has no standards of its own', async () => {
      vi.mocked(findFolderPathInOfficeShelf).mockResolvedValue('Pläne')

      await uploadOfficeShelfDocument(standardsOn, makeFile('Plan_v2.pdf'), request, { onConflict: 'replace', folderId: 'folder-plans', revisionOf: PLAN_ID })
      await uploadOfficeShelfDocument(session, makeFile('Plan_v3.pdf'), request, { onConflict: 'replace', folderId: 'folder-plans', revisionOf: NORM_ID })

      expect(insertDocument).toHaveBeenCalledTimes(2)
    })
  })

  describe('a move', () => {
    beforeEach(() => {
      vi.mocked(findOfficeShelfDocument).mockImplementation(async (id: string) =>
        makeDocument({ id, projectId: null, scope: 'office_shelf', folderId: id === 'norm-1' ? 'folder-fire' : 'folder-plans' }),
      )
    })

    it('refuses to take an Ordner file under the standards tree', async () => {
      await expect(assertMoveKeepsOutOfStandards(standardsOn, 'plan-1', 'folder-standards')).rejects.toBeInstanceOf(UnprocessableError)
      await expect(assertMoveKeepsOutOfStandards(standardsOn, 'plan-1', 'folder-fire')).rejects.toBeInstanceOf(UnprocessableError)
    })

    it('lets a norm move within the standards tree, and a file within the Ordner', async () => {
      await assertMoveKeepsOutOfStandards(standardsOn, 'norm-1', 'folder-standards')
      await assertMoveKeepsOutOfStandards(standardsOn, 'plan-1', 'folder-lookalike')
      await assertMoveKeepsOutOfStandards(standardsOn, 'plan-1', null)
    })

    it('lets everything move while the office has no standards of its own', async () => {
      await assertMoveKeepsOutOfStandards(session, 'plan-1', 'folder-fire')
      expect(findOfficeShelfDocument).not.toHaveBeenCalled()
    })
  })
})
