/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { archiveDocument } from './version-content'
import { document, session } from './version-content.fixtures'
import { getAccessibleDocument } from './access'
import { declareDocuments } from '@/lib/files/declaration'
import { markDocumentNotIndexed } from './repository'
import { setDocumentLifecycle } from './version-repository'
import { recordAuditEvent } from '@/lib/audit/service'
import { maySeeHeld } from '@/lib/upload-screening/quarantine-reviewers'
import { requireProjectAccess } from '@/lib/authz/projects'

const files = vi.hoisted(() => ({ bytes: vi.fn(), upload: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./version-ingest', () => ({
  ingestPublishedUpload: vi.fn(),
  purgeSupersededChunks: vi.fn(),
  agentProvenance: vi.fn(),
  redispatchPublishedVersion: vi.fn(),
}))
vi.mock('./repository', () => ({ findDocumentInOrg: vi.fn(), markDocumentNotIndexed: vi.fn() }))
vi.mock('./version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  findDocumentVersion: vi.fn(),
  findDocumentVersionInOrg: vi.fn(),
  setDocumentLifecycle: vi.fn(),
  swapVersionContent: vi.fn(),
}))
vi.mock('@/lib/conversations/repository', () => ({ findConversationInOrg: vi.fn() }))
vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/conversations/restricted-use', () => ({ admitRestrictedUse: vi.fn() }))
vi.mock('@/lib/projects/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/projects/repository')>()),
  findProjectCollectionName: vi.fn(async () => 'proj_abc'),
}))
vi.mock('@/lib/organizations/service', () => ({
  getOrganizationDisplayName: vi.fn().mockResolvedValue('Büro Nord ZT GmbH'),
}))
vi.mock('@/lib/storage/service', () => ({
  getStorageQuotaBytes: vi.fn().mockResolvedValue(10_000),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn(async () => undefined) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ maySeeHeld: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccessibleDocument).mockResolvedValue(document)
  vi.mocked(maySeeHeld).mockResolvedValue(false)
  vi.mocked(requireProjectAccess).mockResolvedValue(undefined as never)
})

describe('archiveDocument', () => {
  it('leaves the listings without deleting anything, and audits', async () => {
    const result = await archiveDocument(session, 'doc_1')
    expect(result).toEqual({ documentId: 'doc_1', lifecycle: 'archived' })
    expect(setDocumentLifecycle).toHaveBeenCalledWith('doc_1', 'org_1', 'archived')
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'document.archived', targetId: 'doc_1' }),
    )
  })

  it('declares the document again after the row says archived, so the service only keeps it and it stops answering', async () => {
    await archiveDocument(session, 'doc_1')

    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'], {})
    expect(vi.mocked(setDocumentLifecycle).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(declareDocuments).mock.invocationCallOrder[0],
    )
  })

  it('archives while the file service is away, and still audits it', async () => {
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('file service unreachable'))

    await expect(archiveDocument(session, 'doc_1')).resolves.toEqual({ documentId: 'doc_1', lifecycle: 'archived' })

    expect(markDocumentNotIndexed).toHaveBeenCalledWith('doc_1', 'org_1')
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'document.archived' }))
  })

  it('stops saying the document was read, so it no longer shows as citable', async () => {
    await archiveDocument(session, 'doc_1')
    expect(markDocumentNotIndexed).toHaveBeenCalledWith('doc_1', 'org_1')
  })

  it('asks for the right to write the project before it changes a row', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }))

    await expect(archiveDocument(session, 'doc_1')).rejects.toMatchObject({ status: 403 })

    expect(setDocumentLifecycle).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})
