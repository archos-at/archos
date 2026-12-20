/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDocument } from '@/test-utils/db-fixtures'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { AI_PROVENANCE_PROPERTIES } from '@/lib/ai-provenance'
import { PRODUCT_NAME } from '@/lib/brand'
import { FilesRefusal } from '@/lib/files/client'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { getAccessibleDocument } from './access'
import { swapVersionContent } from './version-repository'
import { maySeeHeld } from '@/lib/upload-screening/quarantine-reviewers'
import { bytesReleasedByRewriting, renderVersionBytes, versionMirrorsItem, writeVersionContent } from './version-content'
import { agentDocument, document, version } from './version-content.fixtures'

const files = vi.hoisted(() => ({ bytes: vi.fn(), upload: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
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

describe('renderVersionBytes — the marking survives an update', () => {
  it('re-renders an agent document through its producer, marking and all', async () => {
    const rendered = await renderVersionBytes(agentDocument, version(), '# Aktenvermerk\n\nGK 4.')
    const text = rendered.bytes.toString('utf8')

    expect(text).toContain('# Aktenvermerk')
    expect(text).toContain(`${AI_PROVENANCE_PROPERTIES.generated}=true`)
    expect(text).toContain(`${AI_PROVENANCE_PROPERTIES.generator}=${PRODUCT_NAME}`)
    expect(rendered.contentType).toBe('text/markdown')
    expect(rendered.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/)
  })

  it('leaves a person’s own Markdown exactly as they wrote it', async () => {
    const rendered = await renderVersionBytes(document, version(), '# Von Hand\n')
    expect(rendered.bytes.toString('utf8')).toBe('# Von Hand\n')
  })
})

const PUBLISHED_FILE = '00000000-0000-4000-8000-0000000000b1'
const DRAFT_FILE = '00000000-0000-4000-8000-0000000000b2'
const SHA = 'cd'.repeat(32)

describe('bytesReleasedByRewriting', () => {
  const published = makeDocument({ ...document, fileId: PUBLISHED_FILE, publishedVersionId: 'ver_published' })

  it('releases nothing for a freshly forked draft, because the published bytes stay', () => {
    expect(bytesReleasedByRewriting(published, version({ id: 'ver_draft', fileId: PUBLISHED_FILE, fileSize: 1_000 }))).toBe(0)
  })

  it('releases the size of a draft that has a file of its own', () => {
    expect(bytesReleasedByRewriting(published, version({ id: 'ver_draft', fileId: DRAFT_FILE, fileSize: 1_000 }))).toBe(1_000)
  })

  it('releases the size of the version that IS the item’s bytes, whose file nothing else names', () => {
    const item = makeDocument({ ...published, publishedVersionId: null })
    expect(bytesReleasedByRewriting(item, version({ versionNumber: 1, fileId: PUBLISHED_FILE, fileSize: 1_000 }))).toBe(1_000)
  })
})

describe('writeVersionContent — one file per write, swapped only if unchanged', () => {
  const rendered = {
    bytes: Buffer.from('# neu', 'utf8'),
    contentType: 'text/markdown',
    contentHash: 'sha256:local',
  }
  const read = version({ id: 'ver_draft', versionNumber: 2, fileId: DRAFT_FILE, fileSize: 40, contentHash: 'sha256:alt' })
  const item = makeDocument({ ...agentDocument, fileId: PUBLISHED_FILE, publishedVersionId: 'ver_published' })
  const input = { organizationId: 'org_1', document: item, version: read, rendered, supplier: 'person' as const, writer: 'user_editor', stamp: {} }

  const storedIds = (): string[] => files.upload.mock.calls.map(([, fileId]) => fileId as string)

  beforeEach(() => {
    files.upload.mockImplementation(async (_org: string, id: string) => ({
      id,
      home: 'project.proj_1',
      media: 'text/markdown',
      size: 5,
      sha256: SHA,
      created: '2026-12-08T00:00:00Z',
    }))
    files.forgetFile.mockResolvedValue(undefined)
    vi.mocked(swapVersionContent).mockImplementation(async (swap) => ({
      ok: true,
      version: { ...read, ...swap.patch } as DocumentVersion,
      previousFileUnnamed: true,
    }))
  })

  it('stores the bytes as a new file BEFORE the swap, and swaps on what it read', async () => {
    const order: string[] = []
    files.upload.mockImplementationOnce(async (_org: string, id: string) => {
      order.push('store')
      return { id, home: 'project.proj_1', media: 'text/markdown', size: 5, sha256: SHA, created: '2026-12-08T00:00:00Z' }
    })
    vi.mocked(swapVersionContent).mockImplementationOnce(async (swap) => {
      order.push('swap')
      return { ok: true, version: { ...read, ...swap.patch } as DocumentVersion, previousFileUnnamed: false }
    })

    const swapped = await writeVersionContent({ ...input, stamp: { state: 'draft' } })

    expect(order).toEqual(['store', 'swap'])
    const [organizationId, written, sent] = files.upload.mock.calls[0]
    expect(organizationId).toBe('org_1')
    expect(written).not.toBe(DRAFT_FILE)
    expect(sent).toMatchObject({ home: 'project.proj_1', contentType: 'text/markdown' })
    expect(Buffer.from(sent.body).toString('utf8')).toBe('# neu')
    expect(swapVersionContent).toHaveBeenCalledWith({
      versionId: 'ver_draft',
      documentId: 'doc_1',
      organizationId: 'org_1',
      expected: { state: 'draft', fileId: DRAFT_FILE, contentHash: 'sha256:alt' },
      patch: { state: 'draft', fileId: written, contentType: 'text/markdown', fileSize: 5, contentHash: `sha256:${SHA}`, screenedHash: null },
      mirrorsItem: false,
      itemUploadedBy: 'user_editor',
    })
    expect(swapped.fileId).toBe(written)
    expect(publishShelfChanged).toHaveBeenCalledWith('org_1', { kind: 'project', projectId: 'proj_1' })
  })

  it('writes the size and the sha256 the service answered onto the row, not what it counted itself', async () => {
    await writeVersionContent(input)

    expect(vi.mocked(swapVersionContent).mock.calls[0][0].patch).toMatchObject({ fileSize: 5, contentHash: `sha256:${SHA}` })
  })

  it("clears the agent's bytes on its own document as written, and leaves a person's for screening", async () => {
    await writeVersionContent({ ...input, supplier: 'agent' })
    await writeVersionContent(input)
    await writeVersionContent({ ...input, document: { ...item, authoredBy: 'user' }, supplier: 'agent' })

    expect(vi.mocked(swapVersionContent).mock.calls.map(([call]) => call.patch.screenedHash)).toEqual([`sha256:${SHA}`, null, null])
  })

  it("makes the person who wrote the item's bytes their uploader, and leaves the uploader alone for the agent's", async () => {
    await writeVersionContent(input)
    await writeVersionContent({ ...input, supplier: 'agent' })

    expect(vi.mocked(swapVersionContent).mock.calls.map(([call]) => call.itemUploadedBy)).toEqual(['user_editor', null])
  })

  it('never stores two concurrent replaces as one file', async () => {
    await Promise.all([writeVersionContent(input), writeVersionContent(input)])
    const [first, second] = storedIds()
    expect(first).not.toBe(second)
  })

  it('answers the loser with 409 and forgets the file it stored — never the winner’s', async () => {
    vi.mocked(swapVersionContent).mockResolvedValueOnce({ ok: false, reason: 'conflict' })

    await expect(writeVersionContent(input)).rejects.toMatchObject({ status: 409 })

    expect(files.forgetFile).toHaveBeenCalledTimes(1)
    expect(files.forgetFile).toHaveBeenCalledWith('org_1', storedIds()[0])
    expect(publishShelfChanged).not.toHaveBeenCalled()
  })

  it('forgets the file it stored when the swap itself fails', async () => {
    vi.mocked(swapVersionContent).mockRejectedValueOnce(new Error('connection reset'))

    await expect(writeVersionContent(input)).rejects.toThrow('connection reset')

    expect(files.forgetFile).toHaveBeenCalledTimes(1)
    expect(files.forgetFile).toHaveBeenCalledWith('org_1', storedIds()[0])
  })

  it('forgets the draft’s previous file once no row names it', async () => {
    await writeVersionContent(input)

    expect(files.forgetFile).toHaveBeenCalledTimes(1)
    expect(files.forgetFile).toHaveBeenCalledWith('org_1', DRAFT_FILE)
  })

  it('leaves a shared previous file alone — a fresh fork still names the published file', async () => {
    vi.mocked(swapVersionContent).mockImplementationOnce(async (swap) => ({
      ok: true,
      version: { ...read, ...swap.patch } as DocumentVersion,
      previousFileUnnamed: false,
    }))

    await writeVersionContent({ ...input, version: { ...read, fileId: PUBLISHED_FILE } })

    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('mirrors onto the item when the version IS the item’s bytes', async () => {
    await writeVersionContent({
      ...input,
      document: makeDocument({ ...agentDocument, publishedVersionId: null }),
      version: version({ versionNumber: 1 }),
    })
    expect(swapVersionContent).toHaveBeenCalledWith(expect.objectContaining({ mirrorsItem: true }))
  })

  it('stores under the quota raised by what the rewrite releases, so a draft of its own is charged only its growth', async () => {
    await writeVersionContent(input)

    expect(files.upload.mock.calls[0][2].limit).toBe(10_040)
  })

  it('stores a freshly forked draft under the plain quota, because the published bytes stay', async () => {
    await writeVersionContent({ ...input, version: { ...read, fileId: PUBLISHED_FILE } })

    expect(files.upload.mock.calls[0][2].limit).toBe(10_000)
  })

  it('answers 507 and swaps nothing when the service says the quota is reached', async () => {
    files.upload.mockRejectedValueOnce(
      new FilesRefusal('upload', 507, { error: 'over_limit', message: 'over the limit', used: 9_999, limit: 10_040 }),
    )

    await expect(writeVersionContent(input)).rejects.toMatchObject({
      status: 507,
      details: { quotaBytes: 10_000, usedBytes: 9_999, requestedBytes: 5 },
    })

    expect(swapVersionContent).not.toHaveBeenCalled()
    expect(files.forgetFile).not.toHaveBeenCalled()
  })
})

describe('versionMirrorsItem', () => {
  it('is the published pointer whenever there is one', () => {
    const doc = makeDocument({ ...document, publishedVersionId: 'ver_live' })
    expect(versionMirrorsItem(doc, version({ id: 'ver_live' }))).toBe(true)
    expect(versionMirrorsItem(doc, version({ id: 'ver_draft', versionNumber: 1 }))).toBe(false)
  })

  it('is version 1 before anything has been published', () => {
    const doc = makeDocument({ ...document, publishedVersionId: null })
    expect(versionMirrorsItem(doc, version({ versionNumber: 1 }))).toBe(true)
    expect(versionMirrorsItem(doc, version({ versionNumber: 2 }))).toBe(false)
  })
})
