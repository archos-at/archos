/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDocument } from '@/test-utils/db-fixtures'
import type { Document } from '@/lib/db/schema/documents'
import { NotFoundError } from '@/lib/api/errors'
import { FilesRefusal } from '@/lib/files/client'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { getAccessibleDocument } from './access'
import { findDocumentVersion } from './version-repository'
import { maySeeHeld } from '@/lib/upload-screening/quarantine-reviewers'
import { streamVersionFile } from './version-content'
import { document, session, version } from './version-content.fixtures'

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
})

describe('streamVersionFile — an earlier upload under the same name, as bytes', () => {
  const pdfDocument: Document = makeDocument({ id: 'doc_1', projectId: 'proj_1', filename: 'Werkvertrag Ä.pdf', contentType: 'application/pdf' })
  const FILE = '00000000-0000-4000-8000-0000000000c1'

  beforeEach(() => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(pdfDocument)
    vi.mocked(findDocumentVersion).mockResolvedValue(
      version({ state: 'superseded', contentType: 'application/pdf', fileId: FILE }),
    )
    files.bytes.mockImplementation(async () => new Response('%PDF-1.7 v1'))
    vi.mocked(maySeeHeld).mockResolvedValue(true)
  })

  it('refuses a member the bytes of an earlier upload no verdict judged, reading no byte (ADR-0086)', async () => {
    vi.mocked(maySeeHeld).mockResolvedValue(false)

    await expect(streamVersionFile(session, 'doc_1', 'ver_1')).rejects.toMatchObject({ status: 404 })

    expect(maySeeHeld).toHaveBeenCalledWith(session, pdfDocument)
    expect(files.bytes).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('streams a member an earlier upload whose own verdict passed its bytes (migration 0131)', async () => {
    vi.mocked(maySeeHeld).mockResolvedValue(false)
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...pdfDocument, contentHash: 'sha256:now', screenedHash: 'sha256:now' })
    vi.mocked(findDocumentVersion).mockResolvedValue(
      version({ state: 'superseded', contentType: 'application/pdf', contentHash: 'sha256:abc', screenedHash: 'sha256:abc' }),
    )

    const response = await streamVersionFile(session, 'doc_1', 'ver_1')

    expect(await response.text()).toBe('%PDF-1.7 v1')
    expect(maySeeHeld).not.toHaveBeenCalled()
  })

  it('streams a member the version whose bytes the verdict judged', async () => {
    vi.mocked(maySeeHeld).mockResolvedValue(false)
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...pdfDocument, contentHash: 'sha256:abc', screenedHash: 'sha256:abc' })
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'published', contentType: 'application/pdf' }))

    const response = await streamVersionFile(session, 'doc_1', 'ver_1')

    expect(await response.text()).toBe('%PDF-1.7 v1')
  })

  it('streams the version’s own file, inline for a PDF, and records the hand-over', async () => {
    const response = await streamVersionFile(session, 'doc_1', 'ver_1')

    expect(await response.text()).toBe('%PDF-1.7 v1')
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(response.headers.get('Content-Disposition')).toMatch(/^inline; filename="Werkvertrag _\.pdf"/)
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=300')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(files.bytes).toHaveBeenCalledWith('org_1', FILE)
    expect(recordDocumentAccess).toHaveBeenCalledWith(session, pdfDocument, 'version', { versionId: 'ver_1' })
  })

  it('names an agent document’s version as the listing does, without the place it is kept at', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...pdfDocument, filename: 'generated/doc_1/aktenvermerk.pdf' })

    const response = await streamVersionFile(session, 'doc_1', 'ver_1')

    expect(response.headers.get('Content-Disposition')).toMatch(/^inline; filename="aktenvermerk\.pdf"/)
  })

  it('is an attachment when asked to download, and never frames', async () => {
    const response = await streamVersionFile(session, 'doc_1', 'ver_1', { download: true })

    expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; /)
    expect(response.headers.get('X-Frame-Options')).toBeNull()
  })

  it('never serves script-capable bytes inline: HTML and SVG leave as an octet-stream attachment', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'published', contentType: 'image/svg+xml' }))

    const response = await streamVersionFile(session, 'doc_1', 'ver_1')

    expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; /)
    expect(response.headers.get('Content-Type')).toBe('application/octet-stream')
  })

  it('answers 404 for a version of another document, reading no byte', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(null)

    await expect(streamVersionFile(session, 'doc_2', 'ver_1')).rejects.toMatchObject({ status: 404 })

    expect(findDocumentVersion).toHaveBeenCalledWith('ver_1', 'doc_2', 'org_1')
    expect(files.bytes).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it.each(['draft', 'in_review', 'changes_requested', 'discarded', 'rejected'] as const)(
    'refuses a %s version: unreleased work is not part of the timeline',
    async (state) => {
      vi.mocked(findDocumentVersion).mockResolvedValue(version({ state }))

      await expect(streamVersionFile(session, 'doc_1', 'ver_1')).rejects.toMatchObject({ status: 404 })

      expect(files.bytes).not.toHaveBeenCalled()
    },
  )

  it('refuses a held document before it looks at a version (ADR-0086)', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError())

    await expect(streamVersionFile(session, 'doc_1', 'ver_1')).rejects.toMatchObject({ status: 404 })

    expect(findDocumentVersion).not.toHaveBeenCalled()
    expect(files.bytes).not.toHaveBeenCalled()
  })

  it('says the file is missing when the service no longer holds it', async () => {
    files.bytes.mockRejectedValue(new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'no such file' }))

    await expect(streamVersionFile(session, 'doc_1', 'ver_1')).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('does not hand the bytes over when the log refuses (a folder with its own list)', async () => {
    vi.mocked(recordDocumentAccess).mockRejectedValueOnce(Object.assign(new Error('not recorded'), { status: 503 }))

    await expect(streamVersionFile(session, 'doc_1', 'ver_1')).rejects.toMatchObject({ status: 503 })
  })
})
