/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ upload: vi.fn(), copy: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/analytics/ingest-events', async (original) => ({
  ...(await original<typeof import('@/lib/analytics/ingest-events')>()),
  announceDocumentUploaded: vi.fn(),
}))
vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn().mockResolvedValue({ displayName: null, defaultLocale: 'de', settings: {} }),
}))
vi.mock('@/lib/upload-screening/project-repository', () => ({ findProjectScreeningOverride: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/upload-batches/service', () => ({ acceptedUploadBatchId: vi.fn(async (_session, id) => id ?? null) }))
vi.mock('@/lib/documents/vlm-capability', () => ({ isVlmConfigured: vi.fn().mockResolvedValue(false) }))
vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: vi.fn().mockResolvedValue(undefined),
  getStorageQuotaBytes: vi.fn().mockResolvedValue(50_000),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('./repository', () => ({
  findDocumentInOrg: vi.fn(),
  findLiveDocumentByFilename: vi.fn().mockResolvedValue(null),
  findFreeDocumentName: vi.fn(),
  findFolderPathOnShelf: vi.fn().mockResolvedValue(null),
  insertDocument: vi.fn().mockResolvedValue(undefined),
  replaceDocumentFile: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('./version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  insertDocumentVersion: vi.fn(),
  insertPublishedVersion: vi.fn(async (values: Record<string, unknown>) => ({
    version: { id: 'version_1', state: 'published', versionNumber: 1, ...values },
    superseded: [],
  })),
  findOpenVersion: vi.fn().mockResolvedValue(null),
  findPublishedVersion: vi.fn().mockResolvedValue(null),
}))
vi.mock('./version-effects', () => ({ runEffects: vi.fn().mockResolvedValue(undefined) }))
vi.mock('./revision-title-block', () => ({
  keepCurrentTitleBlock: vi.fn().mockResolvedValue(undefined),
  olderTitleBlockOf: vi.fn().mockResolvedValue(null),
}))
vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))

import { BadRequestError, ConflictError, FileMissingError, NotFoundError } from '@/lib/api/errors'
import { announceDocumentUploaded } from '@/lib/analytics/ingest-events'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getProjectFolderAccess, type ProjectFolderAccess } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { isVlmConfigured } from '@/lib/documents/vlm-capability'
import { NAME_TAKEN_REASON } from '@/lib/documents/name-taken'
import { FilesRefusal } from '@/lib/files/client'
import { declareDocuments } from '@/lib/files/declaration'
import { findProjectInOrg } from '@/lib/projects/repository'
import { assertWithinStorageQuota } from '@/lib/storage/service'
import { makeDocument, makeLiveDocumentMatch, makeProject } from '@/test-utils/db-fixtures'
import { getAccessibleDocument } from './access'
import { OlderTitleBlockError } from './older-revision'
import {
  findDocumentInOrg,
  findFolderPathOnShelf,
  findFreeDocumentName,
  findLiveDocumentByFilename,
  insertDocument,
  replaceDocumentFile,
} from './repository'
import { keepCurrentTitleBlock, olderTitleBlockOf } from './revision-title-block'
import { publishShelfChanged } from './shelf-live'
import { uploadDocument, uploadToShelf, type UploadConflictPolicy } from './shelf-upload'
import { LiveFilenameTakenError, RACED_UPLOAD_ATTEMPTS, ReplacedDocumentGoneError, UploadAlreadyMadeError } from './unique-conflicts'
import { runEffects } from './version-effects'
import { insertPublishedVersion } from './version-repository'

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
const HASH = `sha256:${SHA}`
const REQUEST = new Request('http://x')

const fileNamed = (name = 'plan.pdf', type = 'application/pdf') => new File([new Uint8Array(8)], name, { type })
const makeInput = (overrides: { name?: string; type?: string } = {}) => ({
  projectId: 'proj-1',
  folderId: null,
  onConflict: 'replace' as const,
  file: fileNamed(overrides.name, overrides.type),
})

const storedIds = (): string[] => files.upload.mock.calls.map(([, fileId]) => fileId as string)
const forgotten = (): string[] => files.forgetFile.mock.calls.map(([, fileId]) => fileId as string)

beforeEach(() => {
  files.upload.mockImplementation(async (_org: string, id: string, sent: { contentType: string }) => ({
    id,
    home: 'project.proj-1',
    media: sent.contentType,
    size: 8,
    sha256: SHA,
    created: '2026-12-08T00:00:00Z',
  }))
  files.copy.mockImplementation(async (_org: string, id: string) => ({
    id,
    home: 'project.proj-1',
    media: 'application/pdf',
    size: 8,
    sha256: SHA,
    created: '2026-12-08T00:00:00Z',
  }))
  files.forgetFile.mockResolvedValue(undefined)
  vi.mocked(findProjectInOrg).mockResolvedValue(makeProject())
  vi.mocked(findDocumentInOrg).mockImplementation(async (id) => makeDocument({ id }))
  vi.mocked(findLiveDocumentByFilename).mockResolvedValue(null)
  vi.mocked(insertDocument).mockResolvedValue(undefined)
  vi.mocked(replaceDocumentFile).mockResolvedValue(undefined)
  vi.mocked(declareDocuments).mockResolvedValue([])
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('an upload stores its bytes in the file service and names the file on its rows', () => {
  it('sends the bytes to the home of the project under the quota of the organisation, before any row', async () => {
    const input = makeInput()

    await uploadDocument(session, input, REQUEST)

    expect(files.upload).toHaveBeenCalledTimes(1)
    const [organizationId, fileId, sent] = files.upload.mock.calls[0]
    expect(organizationId).toBe('org-1')
    expect(sent).toEqual({ home: 'project.proj-1', limit: 50_000, contentType: 'application/pdf', body: input.file })
    expect(fileId).toMatch(/^[0-9a-f-]{36}$/)
    expect(files.upload.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(insertDocument).mock.invocationCallOrder[0])
  })

  it('writes the file id, and the size and sha256 the service answered, onto the document and its first version', async () => {
    const result = await uploadDocument(session, makeInput(), REQUEST)

    const [fileId] = storedIds()
    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({
      id: result.documentId,
      organizationId: 'org-1',
      projectId: 'proj-1',
      scope: 'project',
      filename: 'plan.pdf',
      collectionName: 'proj_abc',
      fileId,
      fileSize: 8,
      contentHash: HASH,
      contentType: 'application/pdf',
      status: 'uploaded',
    })
    expect(vi.mocked(insertDocument).mock.calls[0][0]).not.toHaveProperty('storageKey')
    expect(vi.mocked(insertPublishedVersion).mock.calls[0][0]).toMatchObject({
      documentId: result.documentId,
      fileId,
      fileSize: 8,
      contentHash: HASH,
      contentType: 'application/pdf',
    })
    expect(publishShelfChanged).toHaveBeenCalledWith('org-1', { kind: 'project', projectId: 'proj-1' })
  })

  it('declares the document once its rows are written, and answers the state the declaration left its row in', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => makeDocument({ id, status: 'pending' }))

    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(declareDocuments).toHaveBeenCalledTimes(1)
    expect(declareDocuments).toHaveBeenCalledWith('org-1', [result.documentId], { priority: 'normal' })
    expect(vi.mocked(insertPublishedVersion).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(declareDocuments).mock.invocationCallOrder[0],
    )
    expect(result).toEqual({ documentId: result.documentId, status: 'pending', filename: 'plan.pdf', versionId: 'version_1' })
    expect(result).not.toHaveProperty('jobId')
  })

  it('answers a read that ended at the declaration as it ended, never as stored', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => makeDocument({ id, status: 'failed', errorMessage: 'allowance_spent' }))

    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(result.status).toBe('failed')
  })

  it('declares a bulk upload at bulk priority, so mail and imports wait behind what a person dropped', async () => {
    const result = await uploadDocument(session, { ...makeInput(), priority: 'bulk' }, REQUEST)

    expect(declareDocuments).toHaveBeenCalledWith('org-1', [result.documentId], { priority: 'bulk' })
  })

  it('answers the upload as stored when the declaration fails, and leaves the document to the sweep', async () => {
    const refused = new Error('the file service did not answer')
    vi.mocked(declareDocuments).mockRejectedValue(refused)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => makeDocument({ id, status: 'uploaded' }))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(result).toEqual({ documentId: result.documentId, status: 'uploaded', filename: 'plan.pdf', versionId: 'version_1' })
    expect(files.forgetFile).not.toHaveBeenCalled()
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'document.uploaded', targetId: result.documentId }))
    expect(logged).toHaveBeenCalledWith(expect.stringContaining(result.documentId), refused)
    logged.mockRestore()
  })

  it('runs what the caller asked for between the rows and the declaration', async () => {
    const beforeDispatch = vi.fn(async () => undefined)

    const result = await uploadToShelf(session, { kind: 'project', projectId: 'proj-1' }, { ...makeInput(), beforeDispatch }, REQUEST)

    expect(beforeDispatch).toHaveBeenCalledWith(result.documentId)
    expect(beforeDispatch.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(declareDocuments).mock.invocationCallOrder[0])
  })

  it('audits and announces the upload with the size the service measured', async () => {
    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.uploaded',
        targetId: result.documentId,
        metadata: expect.objectContaining({ projectId: 'proj-1', filename: 'plan.pdf', fileSize: 8 }),
      }),
    )
    expect(announceDocumentUploaded).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      expect.objectContaining({ source: 'web', documentId: result.documentId, replaced: false, shelf: 'project' }),
    )
  })

  it('forgets the file when the row cannot be written, and reports why', async () => {
    vi.mocked(insertDocument).mockRejectedValue(new Error('deadlock detected'))

    await expect(uploadDocument(session, makeInput(), REQUEST)).rejects.toThrow('deadlock detected')

    expect(forgotten()).toEqual(storedIds())
    expect(insertPublishedVersion).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('answers 507 with the quota, and writes no row, when the service says the limit is reached', async () => {
    files.upload.mockRejectedValue(new FilesRefusal('upload', 507, { error: 'over_limit', message: 'over the limit', used: 49_999, limit: 50_000 }))

    await expect(uploadDocument(session, makeInput(), REQUEST)).rejects.toMatchObject({
      status: 507,
      details: { quotaBytes: 50_000, usedBytes: 49_999, requestedBytes: 8 },
    })

    expect(insertDocument).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('still asks the quota before it sends a byte, so a full organisation is refused early', async () => {
    vi.mocked(assertWithinStorageQuota).mockRejectedValueOnce(Object.assign(new Error('full'), { status: 507 }))

    await expect(uploadDocument(session, makeInput(), REQUEST)).rejects.toMatchObject({ status: 507 })

    expect(files.upload).not.toHaveBeenCalled()
  })

  it('copies inside the service when the bytes are a file it already holds', async () => {
    const source = { name: 'plan.pdf', type: 'application/pdf', size: 8, fileId: '00000000-0000-4000-8000-0000000000e1' }

    const result = await uploadToShelf(session, { kind: 'project', projectId: 'proj-2' }, { file: source, folderId: null, onConflict: 'refuse' })

    expect(files.upload).not.toHaveBeenCalled()
    const [organizationId, copyId, sent] = files.copy.mock.calls[0]
    expect(organizationId).toBe('org-1')
    expect(sent).toEqual({ from: source.fileId, home: 'project.proj-2', limit: 50_000 })
    expect(copyId).not.toBe(source.fileId)
    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({ id: result.documentId, projectId: 'proj-2', fileId: copyId, contentHash: HASH })
    expect(vi.mocked(insertPublishedVersion).mock.calls[0][0]).toMatchObject({ fileId: copyId })
  })

  it('says that the file to copy is missing, and leaves nothing behind', async () => {
    files.copy.mockRejectedValue(new FilesRefusal('upload', 404, { error: 'no_such_file', message: 'no such file' }))
    const source = { name: 'plan.pdf', type: 'application/pdf', size: 8, fileId: '00000000-0000-4000-8000-0000000000e1' }
    await expect(uploadToShelf(session, { kind: 'project', projectId: 'proj-2' }, { file: source, folderId: null, onConflict: 'refuse' })).rejects.toBeInstanceOf(FileMissingError)
    expect(insertDocument).not.toHaveBeenCalled()
  })
})

describe('uploadDocument server-side type gate', () => {
  it('rejects an image with a 400 when the image-upload flag is off (capability on)', async () => {
    vi.mocked(isVlmConfigured).mockResolvedValue(true)
    vi.stubEnv('REQUIRE_AUTH', 'true')

    await expect(
      uploadDocument({ ...session, featureFlags: [] }, makeInput({ name: 'photo.png', type: 'image/png' }), REQUEST),
    ).rejects.toBeInstanceOf(BadRequestError)

    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('rejects an image when the capability is absent/unconfirmed even with the flag on (fail-closed)', async () => {
    vi.mocked(isVlmConfigured).mockResolvedValue(false)
    vi.stubEnv('FILE_UPLOAD_ACCEPTED_TYPES', '.pdf,.docx,.txt,.md,.png,.jpg,.jpeg')
    vi.stubEnv('REQUIRE_AUTH', 'true')

    await expect(
      uploadDocument({ ...session, featureFlags: ['image-upload'] }, makeInput({ name: 'photo.png', type: 'image/png' }), REQUEST),
    ).rejects.toBeInstanceOf(BadRequestError)
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('accepts an image when the flag is on AND the VLM capability is confirmed', async () => {
    vi.mocked(isVlmConfigured).mockResolvedValue(true)
    vi.stubEnv('REQUIRE_AUTH', 'true')

    const result = await uploadDocument(
      { ...session, featureFlags: ['image-upload'] },
      makeInput({ name: 'photo.png', type: 'image/png' }),
      REQUEST,
    )

    expect(result.status).toBe('completed')
    expect(files.upload.mock.calls[0][2]).toMatchObject({ contentType: 'image/png' })
  })

  it('rejects a type outside the accepted list regardless of flags (general allow-list)', async () => {
    await expect(
      uploadDocument(session, makeInput({ name: 'malware.exe', type: 'application/octet-stream' }), REQUEST),
    ).rejects.toBeInstanceOf(BadRequestError)
    expect(files.upload).not.toHaveBeenCalled()
  })
})

describe('uploadDocument server-side name screening', () => {
  it('refuses a file whose name matches the policy, before anything is stored', async () => {
    await expect(uploadDocument(session, makeInput({ name: 'Schlussrechnung 2026.pdf' }), REQUEST)).rejects.toMatchObject({
      status: 422,
      code: 'UPLOAD_SCREENED',
    })
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('refuses a file because of the folder it sat in, and names the folder', async () => {
    const error = await uploadDocument(
      session,
      { ...makeInput({ name: 'scan_0042.pdf' }), originPath: 'Akt/Personalunterlagen/scan_0042.pdf' },
      REQUEST,
    ).catch((caught: unknown) => caught)
    expect(error).toMatchObject({
      details: { matches: [{ term: 'Personal', segment: 'Personalunterlagen', kind: 'folder' }] },
    })
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('stores a matching file the uploader released, and audits the override', async () => {
    const result = await uploadDocument(session, { ...makeInput({ name: 'Architektenvertrag.pdf' }), screeningRelease: true }, REQUEST)

    expect(result.status).toBe('completed')
    expect(insertDocument).toHaveBeenCalled()
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.screening_overridden',
        metadata: expect.objectContaining({ terms: 'Vertrag' }),
      }),
    )
  })

  it('notes that the uploader released an e-mail to the project, and audits it', async () => {
    await uploadDocument(session, { ...makeInput({ name: 'Anfrage.eml' }), mailRelease: true }, REQUEST)

    const [row] = vi.mocked(insertDocument).mock.calls[0]!
    const metadata = row.metadata as Record<string, unknown>
    expect(metadata.mailReleasedHash).toBe(metadata.ingestContentHash)
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'document.quarantine_released' }))
  })

  it('notes no release on a file that is no e-mail', async () => {
    await uploadDocument(session, { ...makeInput({ name: 'Statische Berechnung.pdf' }), mailRelease: true }, REQUEST)

    expect(vi.mocked(insertDocument).mock.calls[0]![0].metadata ?? {}).not.toHaveProperty('mailReleasedHash')
    expect(recordAuditEvent).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'document.quarantine_released' }))
  })

  it('lets an ordinary plan through without an override event', async () => {
    await uploadDocument(session, makeInput({ name: 'Statische Berechnung.pdf' }), REQUEST)

    expect(insertDocument).toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'document.screening_overridden' }))
  })
})

describe('uploadDocument refuses an IFC model into a restricted folder', () => {
  const restricted = (): ProjectFolderAccess => ({
    hiddenFolderIds: new Set<string>(),
    isVisible: () => true,
    collectionFor: (folderId) => (folderId === 'f-restricted' ? 'proj_abc_r0123456789ab' : 'proj_abc'),
    clearedRestrictedCollections: ['proj_abc_r0123456789ab'],
    levelOf: () => 'write',
    sourceFolderOf: () => null,
    anyRestricted: true,
  })

  it('answers 409 with the reason, and stores nothing', async () => {
    vi.mocked(getProjectFolderAccess).mockResolvedValueOnce(restricted())

    const error = await uploadDocument(
      session,
      { ...makeInput({ name: 'Haus-A.ifc', type: 'application/octet-stream' }), folderId: 'f-restricted' },
      REQUEST,
    ).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ConflictError)
    expect(error).toMatchObject({ status: 409, details: { code: 'IFC_IN_RESTRICTED_FOLDER' } })
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('still files any other document into the restricted folder, under the folder’s own collection', async () => {
    vi.mocked(getProjectFolderAccess).mockResolvedValueOnce(restricted())
    vi.mocked(findFolderPathOnShelf).mockResolvedValueOnce('Leitung')

    await uploadDocument(session, { ...makeInput({ name: 'Bauzeitplan.pdf' }), folderId: 'f-restricted' }, REQUEST)

    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({ folderId: 'f-restricted', collectionName: 'proj_abc_r0123456789ab' })
  })

  it('refuses a folder the project does not have, before a byte is sent', async () => {
    vi.mocked(findFolderPathOnShelf).mockResolvedValueOnce(null)

    await expect(uploadDocument(session, { ...makeInput(), folderId: 'f-gone' }, REQUEST)).rejects.toBeInstanceOf(NotFoundError)
    expect(files.upload).not.toHaveBeenCalled()
  })
})

describe('what the uploader chose is written on the row, for the declaration to read', () => {
  const OLDER_ID = '0b8f3c1e-0d3a-4d2e-9a53-6d1f9d6c2b11'
  const older = (overrides: Parameters<typeof makeDocument>[0] = {}) =>
    makeDocument({ id: OLDER_ID, filename: 'Grundriss_EG_Index_B.pdf', contentHash: 'h', screeningOutcome: 'clean', ...overrides })
  const rowMetadata = () => vi.mocked(insertDocument).mock.calls[0][0].metadata

  it('records the older document a file was filed as the next revision of, with the hash of the bytes it was chosen for', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(older())

    await uploadDocument(session, { ...makeInput({ name: 'Grundriss_EG_Index_C.pdf' }), revisionOf: OLDER_ID }, REQUEST)

    expect(rowMetadata()).toMatchObject({ filingChoice: { revisionOfId: OLDER_ID, chosenAt: expect.any(String) }, ingestContentHash: HASH })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'document.uploaded', metadata: expect.objectContaining({ revisionOf: OLDER_ID }) }),
    )
  })

  it.each([
    ['archived', { lifecycle: 'archived' as const }, 'archived'],
    ['in another collection', { collectionName: 'proj_abc_r_folder1' }, 'different_collection'],
  ])('stores the file as a document of its own when the older document is %s, and reports why it is not linked', async (_label, overrides, reason) => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(older(overrides))

    const result = await uploadDocument(session, { ...makeInput({ name: 'Grundriss_EG_Index_C.pdf' }), revisionOf: OLDER_ID }, REQUEST)

    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ revisionOfIgnored: reason })
    expect(rowMetadata()).not.toHaveProperty('filingChoice')
    const metadata = vi.mocked(recordAuditEvent).mock.calls.find(([event]) => event.action === 'document.uploaded')?.[0].metadata
    expect(metadata).toMatchObject({ revisionOfIgnored: reason })
    expect(metadata).not.toHaveProperty('revisionOf')
  })

  it('records the document type the uploader chose', async () => {
    await uploadDocument(session, { ...makeInput({ name: 'letter.pdf' }), documentType: 'correspondence' }, REQUEST)

    expect(rowMetadata()).toEqual({ filingChoice: { documentType: 'correspondence' }, ingestContentHash: HASH })
  })

  it('records nothing for an upload that chose nothing', async () => {
    await uploadDocument(session, makeInput({ name: 'letter.pdf' }), REQUEST)

    expect(rowMetadata()).toBeNull()
    expect(vi.mocked(recordAuditEvent).mock.calls.at(-1)?.[0].metadata).not.toHaveProperty('revisionOf')
  })

  it('announces a bulk upload as mail', async () => {
    await uploadDocument(session, { ...makeInput(), priority: 'bulk' }, REQUEST)

    expect(announceDocumentUploaded).toHaveBeenCalledWith('org-1', 'user-1', expect.objectContaining({ source: 'mail' }))
  })
})

describe('re-uploading a filename this collection already holds', () => {
  const existing = makeLiveDocumentMatch({ id: 'doc-existing', fileSize: 900, contentHash: null, folderId: null, status: 'completed' })

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    vi.mocked(findLiveDocumentByFilename).mockResolvedValue(existing)
  })

  describe('onto a quarantined file', () => {
    beforeEach(() => {
      vi.mocked(requireProjectAccess).mockImplementation(async (_s, _projectId, permission) => {
        if (permission === 'project:manage') throw new NotFoundError('Project not found')
        return { role: 'project-viewer', closed: false, readsBecauseClosed: false }
      })
    })

    it("refuses to replace somebody else's, tells nothing about it, and forgets the bytes it had stored", async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue({ ...existing, createdBy: 'user-other', status: 'quarantined' as const })

      const details = await uploadDocument(session, makeInput(), REQUEST).catch((error: ConflictError) => error.details)

      expect(details).toStrictEqual({ reason: NAME_TAKEN_REASON })
      expect(replaceDocumentFile).not.toHaveBeenCalled()
      expect(forgotten()).toEqual(storedIds())
    })

    it('refuses its uploader too, saying it waits in quarantine and naming it', async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue({ ...existing, createdBy: 'user-1', status: 'quarantined' as const })

      await expect(uploadDocument(session, makeInput(), REQUEST)).rejects.toMatchObject({
        details: { reason: 'quarantined', documentId: 'doc-existing', ownUpload: true },
      })
      expect(replaceDocumentFile).not.toHaveBeenCalled()
    })
  })

  describe('as the next revision whose title block reads older', () => {
    const older = { reason: 'older_title_block' as const, file: { code: 'B', issuedOn: '2026-11-06' }, current: { code: 'C', issuedOn: '2026-11-27', number: 3 } }

    beforeEach(() => {
      vi.mocked(olderTitleBlockOf).mockResolvedValue(older)
      vi.mocked(getAccessibleDocument).mockResolvedValue(makeDocument({ id: 'doc-existing' }))
    })

    afterEach(() => {
      vi.mocked(olderTitleBlockOf).mockResolvedValue(null)
    })

    it('waits for a yes before it replaces anything, when the upload asks to be warned, and keeps no file', async () => {
      const refusal = uploadDocument(session, { ...makeInput(), olderRevision: 'warn' }, REQUEST)

      await expect(refusal).rejects.toBeInstanceOf(OlderTitleBlockError)
      await expect(refusal).rejects.toMatchObject({ details: older })
      expect(vi.mocked(getAccessibleDocument).mock.calls.at(-1)?.[1]).toBe('doc-existing')
      expect(replaceDocumentFile).not.toHaveBeenCalled()
      expect(forgotten()).toEqual(storedIds())
    })

    it('lands on "Upload anyway", and does not look when no warning was asked for', async () => {
      await uploadDocument(session, { ...makeInput(), olderRevision: 'accept' }, REQUEST)
      await uploadDocument(session, makeInput(), REQUEST)

      expect(olderTitleBlockOf).not.toHaveBeenCalled()
      expect(replaceDocumentFile).toHaveBeenCalledTimes(2)
    })

    it('keeps the title block of the revision it replaces first, warned or not', async () => {
      await uploadDocument(session, makeInput(), REQUEST)

      expect(vi.mocked(keepCurrentTitleBlock).mock.calls.at(-1)?.[1]).toMatchObject({ id: 'doc-existing' })
      expect(vi.mocked(keepCurrentTitleBlock).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(replaceDocumentFile).mock.invocationCallOrder[0],
      )
    })

    it('replaces all the same when keeping the title block fails', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      vi.mocked(keepCurrentTitleBlock).mockRejectedValueOnce(new Error('the reader is down'))

      await uploadDocument(session, makeInput(), REQUEST)

      expect(replaceDocumentFile).toHaveBeenCalledOnce()
    })

    it('does not look at a new document', async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue(null)

      await uploadDocument(session, { ...makeInput({ name: 'neu.pdf' }), olderRevision: 'warn' }, REQUEST)

      expect(olderTitleBlockOf).not.toHaveBeenCalled()
      expect(keepCurrentTitleBlock).not.toHaveBeenCalled()
      expect(insertDocument).toHaveBeenCalled()
    })
  })

  it('keeps the document id and replaces its file instead of inserting a second row', async () => {
    const result = await uploadDocument(session, makeInput(), REQUEST)

    const [fileId] = storedIds()
    expect(result.documentId).toBe('doc-existing')
    expect(insertDocument).not.toHaveBeenCalled()
    expect(replaceDocumentFile).toHaveBeenCalledWith(
      'org-1',
      'doc-existing',
      expect.objectContaining({ fileId, fileSize: 8, contentHash: HASH, contentType: 'application/pdf', createdBy: 'user-1' }),
    )
    expect(publishShelfChanged).toHaveBeenCalledWith('org-1', { kind: 'project', projectId: 'proj-1' })
  })

  it('stores every re-upload as a file of its own, and leaves the file it replaces to the version that names it', async () => {
    await uploadDocument(session, makeInput(), REQUEST)
    await uploadDocument(session, makeInput(), REQUEST)

    const [first, second] = storedIds()
    expect(first).not.toBe(second)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('records the version with the file THIS upload stored, not whatever the row says now', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-existing', fileId: '00000000-0000-4000-8000-00000000beef' }))

    await uploadDocument(session, makeInput(), REQUEST)

    const recorded = vi.mocked(insertPublishedVersion).mock.calls.at(-1)?.[0]
    expect(recorded?.fileId).toBe(storedIds()[0])
    expect(recorded).not.toHaveProperty('versionNumber')
  })

  it('records that these are new bytes rather than a new document, and declares it under its own id', async () => {
    await uploadDocument(session, makeInput(), REQUEST)

    const event = vi.mocked(recordAuditEvent).mock.calls.at(-1)?.[0]
    expect(event?.targetId).toBe('doc-existing')
    expect(event?.metadata).toMatchObject({ replaced: true })
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-existing'], { priority: 'normal' })
  })

  describe('and the bytes are the ones already stored', () => {
    it('decides it from the sha256 the service answered: writes no row, declares nothing, keeps the document and forgets the second copy', async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue(makeLiveDocumentMatch({ ...existing, contentHash: HASH }))

      const result = await uploadDocument(session, makeInput(), REQUEST)

      expect(result).toMatchObject({ documentId: 'doc-existing', unchanged: true })
      expect(replaceDocumentFile).not.toHaveBeenCalled()
      expect(insertDocument).not.toHaveBeenCalled()
      expect(insertPublishedVersion).not.toHaveBeenCalled()
      expect(declareDocuments).not.toHaveBeenCalled()
      expect(forgotten()).toEqual(storedIds())
    })

    it('replaces other bytes under the same name', async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue(makeLiveDocumentMatch({ ...existing, contentHash: 'sha256:other' }))

      await uploadDocument(session, makeInput(), REQUEST)

      expect(replaceDocumentFile).toHaveBeenCalled()
      expect(files.forgetFile).not.toHaveBeenCalled()
    })

    it('still replaces when the document has not landed — a failure must be retryable', async () => {
      vi.mocked(findLiveDocumentByFilename).mockResolvedValue(
        makeLiveDocumentMatch({ ...existing, contentHash: HASH, status: 'failed' as const }),
      )

      await uploadDocument(session, makeInput(), REQUEST)

      expect(replaceDocumentFile).toHaveBeenCalled()
      expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-existing'], { priority: 'normal' })
    })
  })

  it('probes and stores the name in one Unicode form', async () => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValue(null)

    const result = await uploadDocument(session, makeInput({ name: 'Prüfbericht.pdf' }), REQUEST)

    expect(vi.mocked(findLiveDocumentByFilename).mock.calls.at(-1)?.[2]).toBe('Prüfbericht.pdf')
    expect(vi.mocked(insertDocument).mock.calls.at(-1)?.[0]).toMatchObject({ filename: 'Prüfbericht.pdf' })
    expect(result.filename).toBe('Prüfbericht.pdf')
  })
})

describe('a delete that lands after the upload wrote its row', () => {
  beforeEach(() => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)
  })

  it('answers 409, declares nothing and forgets its file', async () => {
    await expect(uploadDocument(session, makeInput(), REQUEST)).rejects.toMatchObject({
      status: 409,
      details: { reason: 'deleted_during_upload' },
    })

    expect(insertPublishedVersion).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
    expect(forgotten()).toEqual(storedIds())
  })

  it('does not retry it as a first upload', async () => {
    await expect(uploadDocument(session, makeInput(), REQUEST)).rejects.toMatchObject({ status: 409 })
    expect(insertDocument).toHaveBeenCalledTimes(1)
    expect(files.upload).toHaveBeenCalledTimes(1)
  })
})

describe('a re-upload whose document is deleted underneath it', () => {
  const existing = makeLiveDocumentMatch({ id: 'doc-deleted', fileSize: 900, contentHash: null, folderId: null, status: 'completed' })

  beforeEach(() => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValueOnce(existing).mockResolvedValueOnce(null)
    vi.mocked(replaceDocumentFile).mockRejectedValueOnce(new ReplacedDocumentGoneError('doc-deleted'))
  })

  it('files the same stored file as a first upload under a new id, without sending the bytes twice', async () => {
    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(replaceDocumentFile).toHaveBeenCalledTimes(1)
    expect(insertDocument).toHaveBeenCalledTimes(1)
    const inserted = vi.mocked(insertDocument).mock.calls[0][0]
    expect(inserted).toMatchObject({ filename: 'plan.pdf', fileId: storedIds()[0] })
    expect(inserted.id).not.toBe('doc-deleted')
    expect(result.documentId).toBe(inserted.id)
    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(files.forgetFile).not.toHaveBeenCalled()
    expect(vi.mocked(recordAuditEvent).mock.calls.at(-1)?.[0]?.metadata).not.toHaveProperty('replaced')
  })
})

describe('an upload into a folder that holds the name: the Finder’s three answers', () => {
  const PLANS = 'folder-plans'
  const holder = makeLiveDocumentMatch({ id: 'doc-plan', filename: 'Plan.pdf', folderId: PLANS, status: 'completed' })
  const into = (onConflict: UploadConflictPolicy, folderId: string = PLANS) =>
    uploadDocument(session, { ...makeInput(), folderId, onConflict }, REQUEST)
  const holding = (held: typeof holder) =>
    vi.mocked(findLiveDocumentByFilename).mockImplementation(async (_org, place) => (place.folderId === PLANS ? held : null))

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
    vi.mocked(findFolderPathOnShelf).mockResolvedValue('Pläne')
    holding(holder)
    vi.mocked(findFreeDocumentName).mockReset().mockResolvedValue('plan 2.pdf')
  })

  afterEach(() => {
    vi.mocked(findFolderPathOnShelf).mockResolvedValue(null)
  })

  it('asks first: 409 name_conflict naming what is there and the next free name, writes no row and keeps no file', async () => {
    await expect(into('refuse')).rejects.toMatchObject({
      status: 409,
      details: {
        reason: 'name_conflict',
        name: 'plan.pdf',
        folderId: PLANS,
        existingDocumentId: 'doc-plan',
        existingName: 'Plan.pdf',
        suggestedName: 'plan 2.pdf',
      },
    })
    expect(vi.mocked(findLiveDocumentByFilename).mock.calls[0]?.slice(1)).toEqual([{ folderId: PLANS, collectionName: 'proj_abc' }, 'plan.pdf'])
    expect(findFreeDocumentName).toHaveBeenCalledWith('org-1', { folderId: PLANS, collectionName: 'proj_abc' }, 'plan.pdf')
    expect(insertDocument).not.toHaveBeenCalled()
    expect(replaceDocumentFile).not.toHaveBeenCalled()
    expect(forgotten()).toEqual(storedIds())
  })

  it('does not ask about the very bytes that are already there: nothing to decide', async () => {
    holding({ ...holder, contentHash: HASH })

    const result = await into('refuse')

    expect(result).toMatchObject({ documentId: 'doc-plan', unchanged: true, filename: 'Plan.pdf' })
    expect(forgotten()).toEqual(storedIds())
  })

  it('„Beide behalten“ stores the file as a document of its own beside it, under the next free name', async () => {
    const result = await into('keep_both')

    expect(result.documentId).not.toBe('doc-plan')
    expect(result.filename).toBe('plan 2.pdf')
    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({ filename: 'plan 2.pdf', folderId: PLANS })
    expect(replaceDocumentFile).not.toHaveBeenCalled()
  })

  it('„Beide behalten“ takes the next name again when a racing upload took the free one, with the file it already stored', async () => {
    vi.mocked(findFreeDocumentName).mockResolvedValueOnce('plan 2.pdf').mockResolvedValueOnce('plan 3.pdf')
    vi.mocked(insertDocument).mockRejectedValueOnce(new LiveFilenameTakenError('plan 2.pdf'))

    const result = await into('keep_both')

    expect(insertDocument).toHaveBeenCalledTimes(2)
    expect(vi.mocked(insertDocument).mock.calls[1][0]).toMatchObject({ filename: 'plan 3.pdf', fileId: storedIds()[0] })
    expect(result.filename).toBe('plan 3.pdf')
    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('„Beide behalten“ gives up after a few lost races, and forgets the file', async () => {
    vi.mocked(insertDocument).mockRejectedValue(new LiveFilenameTakenError('plan 9.pdf'))

    await expect(into('keep_both')).rejects.toMatchObject({ status: 409, details: { reason: 'live_name_taken' } })

    expect(insertDocument).toHaveBeenCalledTimes(RACED_UPLOAD_ATTEMPTS)
    expect(forgotten()).toEqual(storedIds())
  })

  it('„Überspringen“ leaves the folder as it was, names the document that is there, and sends no byte', async () => {
    const result = await into('skip')

    expect(result).toEqual({ documentId: 'doc-plan', status: 'completed', filename: 'Plan.pdf', skipped: true, existingDocumentId: 'doc-plan' })
    expect(files.upload).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('„Ersetzen“ makes the file the next version of the document there, under the name it holds', async () => {
    const result = await into('replace')

    expect(result).toMatchObject({ documentId: 'doc-plan', filename: 'Plan.pdf' })
    expect(insertDocument).not.toHaveBeenCalled()
    expect(replaceDocumentFile).toHaveBeenCalledWith('org-1', 'doc-plan', expect.objectContaining({ folderId: PLANS }))
  })

  it('lands on the document it names, whatever another document in the folder is called', async () => {
    const result = await into({ replaces: 'doc-named' })

    expect(result.documentId).toBe('doc-named')
    expect(findLiveDocumentByFilename).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
    expect(replaceDocumentFile).toHaveBeenCalledWith('org-1', 'doc-named', expect.objectContaining({ folderId: PLANS }))
  })

  it('refuses when the document it names is gone, and never files the bytes as another document', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)

    await expect(into({ replaces: 'doc-gone' })).rejects.toMatchObject({ status: 409, details: { reason: 'replaced_document_gone' } })
    expect(insertDocument).not.toHaveBeenCalled()
    expect(forgotten()).toEqual(storedIds())
  })

  it('tells nothing about a held file of somebody else: the name is taken, and that is all', async () => {
    holding({ ...holder, status: 'quarantined', createdBy: 'user-other' })
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, _projectId, permission) => {
      if (permission === 'project:manage') throw new NotFoundError('Project not found')
      return { role: 'project-viewer', closed: false, readsBecauseClosed: false }
    })

    for (const onConflict of ['refuse', 'skip'] as const) {
      const details = await into(onConflict).catch((error: ConflictError) => error.details)
      expect(details).toStrictEqual({ reason: NAME_TAKEN_REASON })
    }
    expect(insertDocument).not.toHaveBeenCalled()
    expect(forgotten()).toEqual(storedIds())
  })

  it('files the same name into ANOTHER folder as a document of its own: never a new version, and the other never moves', async () => {
    const result = await into('replace', 'folder-other')

    expect(result.documentId).not.toBe('doc-plan')
    expect(replaceDocumentFile).not.toHaveBeenCalled()
    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({ folderId: 'folder-other', filename: 'plan.pdf' })
  })
})

describe('two FIRST uploads of one filename at once', () => {
  const winner = makeLiveDocumentMatch({ id: 'doc-winner', fileSize: 8, contentHash: null, folderId: null, status: 'uploaded' as const })

  beforeEach(() => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValueOnce(null).mockResolvedValueOnce(winner)
    vi.mocked(insertDocument).mockRejectedValueOnce(new LiveFilenameTakenError('plan.pdf'))
  })

  it('records the loser as a new version of the winner’s document, with the one file it stored', async () => {
    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(result.documentId).toBe('doc-winner')
    expect(insertDocument).toHaveBeenCalledTimes(1)
    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(replaceDocumentFile).toHaveBeenCalledWith('org-1', 'doc-winner', expect.objectContaining({ fileId: storedIds()[0], fileSize: 8 }))
    expect(vi.mocked(findDocumentInOrg).mock.calls.at(-1)?.[0]).toBe('doc-winner')
    expect(insertPublishedVersion).toHaveBeenCalledTimes(1)
    expect(files.forgetFile).not.toHaveBeenCalled()
    expect(vi.mocked(recordAuditEvent).mock.calls.at(-1)?.[0]?.metadata).toMatchObject({ replaced: true })
    expect(runEffects).toHaveBeenCalledTimes(1)
  })
})

describe('an upload sent again because its answer was lost', () => {
  const uploadKey = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'
  const sent = (overrides: Parameters<typeof makeInput>[0] & { uploadKey?: string } = {}, who = session) =>
    uploadDocument(who, { ...makeInput(overrides), onConflict: 'keep_both', uploadKey: overrides.uploadKey ?? uploadKey }, REQUEST)
  let made: Set<string>

  beforeEach(() => {
    made = new Set()
    vi.mocked(insertDocument).mockImplementation(async ({ id }) => void made.add(String(id)))
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => (made.has(id) ? makeDocument({ id }) : null))
  })

  it('answers with the document the first sending made, writes no second one and keeps no second file', async () => {
    const first = await sent()
    const again = await sent()

    expect(again).toMatchObject({ documentId: first.documentId, unchanged: true })
    expect(insertDocument).toHaveBeenCalledTimes(1)
    expect(forgotten()).toEqual([storedIds()[1]])
  })

  it('answers with it too when both run at once and the other wrote it first', async () => {
    vi.mocked(insertDocument).mockImplementationOnce(async ({ id }) => {
      made.add(String(id))
      throw new UploadAlreadyMadeError()
    })

    expect((await sent()).documentId).toBe([...made][0])
    expect(insertDocument).toHaveBeenCalledTimes(1)
  })

  it('is another document under another key, another name or from another person', async () => {
    await sent()
    await sent({ uploadKey: '6a6b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c22' })
    await sent({ name: 'schnitt.pdf' })
    await sent({}, { ...session, userId: 'user-2' })

    expect(made.size).toBe(4)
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
  const readOnlyIn = (folder: string): ProjectFolderAccess => ({ ...restricted, levelOf: (folderId) => (folderId === folder ? 'read' : 'write') })

  beforeEach(() => {
    vi.mocked(getProjectFolderAccess).mockResolvedValue(restricted)
    vi.mocked(findFolderPathOnShelf).mockResolvedValue('Verwaltung/Verträge')
  })

  afterEach(() => {
    vi.mocked(findFolderPathOnShelf).mockResolvedValue(null)
    vi.mocked(getProjectFolderAccess).mockImplementation(async (_session, _project, collection) => ({
      ...restricted,
      hiddenFolderIds: new Set<string>(),
      isVisible: () => true,
      collectionFor: () => collection,
      clearedRestrictedCollections: [],
      anyRestricted: false,
    }))
  })

  it('files an upload into the collection its folder puts it in, and probes the name there', async () => {
    await uploadDocument(session, { ...makeInput(), folderId: 'folder-cleared' }, REQUEST)

    expect(vi.mocked(findLiveDocumentByFilename).mock.calls.at(-1)?.slice(1)).toEqual([
      { folderId: 'folder-cleared', collectionName: RESTRICTED_COLLECTION },
      'plan.pdf',
    ])
    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({ collectionName: RESTRICTED_COLLECTION })
  })

  it('refuses an upload into a folder the uploader may only read, before a byte is sent (ADR-0088)', async () => {
    vi.mocked(getProjectFolderAccess).mockResolvedValue(readOnlyIn('folder-read'))

    await expect(uploadDocument(session, { ...makeInput(), folderId: 'folder-read' }, REQUEST)).rejects.toMatchObject({
      status: 403,
      details: { reason: 'folder-read-only' },
    })
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('files a name a folder the uploader may only read holds as a document of its own, beside it', async () => {
    vi.mocked(getProjectFolderAccess).mockResolvedValue(readOnlyIn('folder-read'))
    const readOnly = makeLiveDocumentMatch({ id: 'doc-read', folderId: 'folder-read' })
    vi.mocked(findLiveDocumentByFilename).mockImplementation(async (_org, place) => (place.folderId === 'folder-read' ? readOnly : null))

    const result = await uploadDocument(session, makeInput(), REQUEST)

    expect(result.documentId).not.toBe('doc-read')
    expect(replaceDocumentFile).not.toHaveBeenCalled()
    expect(vi.mocked(insertDocument).mock.calls[0][0]).toMatchObject({ folderId: null, filename: 'plan.pdf' })
  })

  it('refuses an upload into a folder the uploader may not see, as not found', async () => {
    await expect(uploadDocument(session, { ...makeInput(), folderId: HIDDEN }, REQUEST)).rejects.toBeInstanceOf(NotFoundError)
    expect(files.upload).not.toHaveBeenCalled()
  })
})

describe('uploadToShelf — the index a content arrived under', () => {
  it('records it for the name the file came in under, on a new document and on one that keeps its own name', async () => {
    await uploadDocument(session, makeInput({ name: 'Plan_Index_B.pdf' }), REQUEST)
    vi.mocked(findLiveDocumentByFilename).mockResolvedValue(makeLiveDocumentMatch({ id: 'doc-1', filename: 'Plan_Index_B.pdf', contentHash: 'sha256:old' }))
    await uploadDocument(session, { ...makeInput({ name: 'Plan_Index_B.pdf' }), arrivedAs: 'Plan_Index_C.pdf' }, REQUEST)

    expect(vi.mocked(insertDocument).mock.calls[0][0].metadata).toEqual({ arrivedNameIndex: { index: 'B', contentHash: HASH } })
    expect(vi.mocked(replaceDocumentFile).mock.calls[0][2].metadata).toEqual({ arrivedNameIndex: { index: 'C', contentHash: HASH } })
  })
})
