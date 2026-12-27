/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ upload: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/documents/forget', () => ({ eraseDocument: vi.fn() }))

vi.mock('@/lib/documents/version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  insertDocumentVersion: vi.fn(),
  insertPublishedVersion: vi.fn(async (values: Record<string, unknown>) => ({
    version: { id: 'version_1', state: 'published', versionNumber: 1, ...values },
    superseded: [],
  })),
  findPublishedVersion: vi.fn().mockResolvedValue(null),
  findOpenVersion: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/documents/version-effects', () => ({ runEffects: vi.fn().mockResolvedValue(undefined) }))

const CONVERSATION_ID = 's_11111111-2222-3333-4444-555555555555'
const ORG_ID = 'org_1'
const USER_ID = 'user_me'
const SHA = 'ef'.repeat(32)
const HASH = `sha256:${SHA}`

vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/analytics/ingest-events', () => ({ announceDocumentUploaded: vi.fn() }))
vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn(async () => ({ displayName: null, defaultLocale: 'de', settings: {} })),
  writeDedicatedOrgSetting: vi.fn(),
}))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/conversations/service', () => ({
  assertConversationAcceptsUploads: vi.fn(),
  createConversation: vi.fn(),
}))
vi.mock('@/lib/documents/upload-type', () => ({ assertUploadTypeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/documents/reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn() }))
vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: vi.fn(),
  getStorageQuotaBytes: vi.fn().mockResolvedValue(null),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({
  findLiveDocumentByFilename: vi.fn(),
  insertDocument: vi.fn(),
  replaceDocumentFile: vi.fn(),
  findDocumentInOrg: vi.fn(async (id: string) =>
    (await import('@/test-utils/db-fixtures')).makeDocument({
      id,
      projectId: null,
      scope: 'session',
      conversationId: 's_11111111-2222-3333-4444-555555555555',
    }),
  ),
}))
vi.mock('@/lib/compliance/repository', () => ({
  isCoveredByActiveHold: vi.fn().mockResolvedValue(false),
}))
vi.mock('./repository', () => ({
  deleteSessionDocument: vi.fn(),
  findSessionDocument: vi.fn(),
  listSessionDocuments: vi.fn(),
  SESSION_DOCUMENT_LIST_LIMIT: 100,
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { findDocumentInOrg, findLiveDocumentByFilename, insertDocument, replaceDocumentFile } from '@/lib/documents/repository'
import { makeDocument } from '@/test-utils/db-fixtures'
import type { DocumentStatus } from '@/lib/documents/document-status'
import { ConflictError } from '@/lib/api/errors'
import { isCoveredByActiveHold } from '@/lib/compliance/repository'
import { FilesRefusal } from '@/lib/files/client'
import { declareDocuments } from '@/lib/files/declaration'
import { requireResourceAccess } from '@/lib/sharing/access'
import { createConversation } from '@/lib/conversations/service'
import {
  deleteSessionDocument as deleteSessionDocumentRow,
  findSessionDocument,
  listSessionDocuments as listSessionDocumentRows,
} from './repository'
import { reconcileDocumentStatuses } from '@/lib/documents/reconcile-status'
import { deleteSessionDocument, listSessionDocuments, uploadSessionDocument } from './service'
import { LiveFilenameTakenError, RACED_UPLOAD_ATTEMPTS, ReplacedDocumentGoneError } from '@/lib/documents/unique-conflicts'
import { insertPublishedVersion } from '@/lib/documents/version-repository'
import { eraseDocument } from '@/lib/documents/forget'
import { makeLiveDocumentMatch } from '@/test-utils/db-fixtures'

const session = {
  userId: USER_ID,
  organizationId: ORG_ID,
  email: 'me@example.test',
  permissions: [],
} as unknown as AuthorizedSession

function file(name = 'brandschutz.pdf'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'application/pdf' })
}

const EXISTING_FILE = '00000000-0000-4000-8000-0000000000e0'
const existing = makeLiveDocumentMatch({
  id: 'doc-existing',
  filename: 'brandschutz.pdf',
  fileId: EXISTING_FILE,
  fileSize: 900,
  contentHash: null,
  folderId: null,
  status: 'completed',
})

const REQUEST = new Request('http://x')
const upload = (name?: string) => uploadSessionDocument(session, { conversationId: CONVERSATION_ID, file: file(name) }, REQUEST)
const storedIds = (): string[] => files.upload.mock.calls.map(([, fileId]) => fileId as string)
const forgotten = (): string[] => files.forgetFile.mock.calls.map(([, fileId]) => fileId as string)

const sessionRow = (id: string, status: DocumentStatus) =>
  makeDocument({ id, projectId: null, scope: 'session', conversationId: CONVERSATION_ID, status })

beforeEach(() => {
  vi.clearAllMocks()
  files.upload.mockImplementation(async (_org: string, id: string) => ({
    id,
    home: `chat.${CONVERSATION_ID}`,
    media: 'application/pdf',
    size: 3,
    sha256: SHA,
    created: '2026-12-08T00:00:00Z',
  }))
  files.forgetFile.mockResolvedValue(undefined)
  vi.mocked(findLiveDocumentByFilename).mockResolvedValue(null)
  vi.mocked(findDocumentInOrg).mockImplementation(async (id) => sessionRow(id, 'completed'))
  vi.mocked(insertDocument).mockResolvedValue(undefined)
  vi.mocked(replaceDocumentFile).mockResolvedValue(undefined)
  vi.mocked(eraseDocument).mockImplementation(async (_id, _org, deleteRow) => {
    await deleteRow({} as never)
  })
})

describe('uploadSessionDocument, a genuinely new file', () => {
  it('stores the bytes in the home of the chat, then writes a row that names the file and what the service measured', async () => {
    const attached = file('neu.pdf')

    const result = await uploadSessionDocument(session, { conversationId: CONVERSATION_ID, file: attached }, REQUEST)

    const [organizationId, fileId, sent] = files.upload.mock.calls[0]
    expect(organizationId).toBe(ORG_ID)
    expect(sent).toEqual({ home: `chat.${CONVERSATION_ID}`, limit: undefined, contentType: 'application/pdf', body: attached })
    expect(insertDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        id: result.documentId,
        scope: 'session',
        conversationId: CONVERSATION_ID,
        filename: 'neu.pdf',
        fileId,
        fileSize: 3,
        contentHash: HASH,
        status: 'uploaded',
      }),
    )
    expect(files.upload.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(insertDocument).mock.invocationCallOrder[0])
    expect(replaceDocumentFile).not.toHaveBeenCalled()
  })

  it('records the first version with the same file, declares the document, and answers the state the declaration left its row in', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => sessionRow(id, 'pending'))

    const result = await upload('neu.pdf')

    expect(vi.mocked(insertPublishedVersion).mock.calls[0][0]).toMatchObject({ documentId: result.documentId, fileId: storedIds()[0], contentHash: HASH })
    expect(declareDocuments).toHaveBeenCalledWith(ORG_ID, [result.documentId])
    expect(vi.mocked(insertPublishedVersion).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(declareDocuments).mock.invocationCallOrder[0],
    )
    expect(result).toEqual({ documentId: result.documentId, status: 'pending', filename: 'neu.pdf', collectionName: CONVERSATION_ID })
  })

  it('answers the upload as stored when the declaration fails, and leaves the document to the sweep', async () => {
    const refused = new Error('the file service did not answer')
    vi.mocked(declareDocuments).mockRejectedValueOnce(refused)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => sessionRow(id, 'uploaded'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await upload('neu.pdf')

    expect(result).toEqual({ documentId: result.documentId, status: 'uploaded', filename: 'neu.pdf', collectionName: CONVERSATION_ID })
    expect(files.forgetFile).not.toHaveBeenCalled()
    expect(logged).toHaveBeenCalledWith(expect.stringContaining(result.documentId), refused)
    logged.mockRestore()
  })

  it('forgets the file when the row cannot be written', async () => {
    vi.mocked(insertDocument).mockRejectedValue(new Error('deadlock detected'))

    await expect(upload('neu.pdf')).rejects.toThrow('deadlock detected')

    expect(forgotten()).toEqual(storedIds())
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('answers 507 and writes no row when the service says the quota is reached', async () => {
    files.upload.mockRejectedValue(new FilesRefusal('upload', 507, { error: 'over_limit', message: 'over the limit', used: 10, limit: 10 }))

    await expect(upload('neu.pdf')).rejects.toMatchObject({ status: 507 })

    expect(insertDocument).not.toHaveBeenCalled()
  })
})

describe('uploadSessionDocument, a file already attached under that name', () => {
  beforeEach(() => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValue(existing)
  })

  it('starts the chat in Persönlich when the upload comes before its create and it has no project', async () => {
    await upload()

    expect(createConversation).toHaveBeenCalledWith(session, { id: CONVERSATION_ID, projectId: null, personal: true })
  })

  it('probes the conversation\'s own collection, not the project\'s, which has no folders', async () => {
    await upload()

    expect(findLiveDocumentByFilename).toHaveBeenCalledWith(ORG_ID, { folderId: null, collectionName: CONVERSATION_ID }, 'brandschutz.pdf')
  })

  it('takes a name that differs only in case as the same attachment, and keeps the name it was stored under', async () => {
    const result = await upload('BRANDSCHUTZ.pdf')

    expect(vi.mocked(replaceDocumentFile).mock.calls.at(-1)?.[1]).toBe('doc-existing')
    expect(result.filename).toBe('brandschutz.pdf')
  })

  it('keeps the document id and replaces the file of the row instead of inserting a second one', async () => {
    const result = await upload()

    expect(result).toMatchObject({ documentId: 'doc-existing', replaced: true })
    expect(insertDocument).not.toHaveBeenCalled()
    expect(replaceDocumentFile).toHaveBeenCalledWith(
      ORG_ID,
      'doc-existing',
      expect.objectContaining({
        fileId: storedIds()[0],
        fileSize: 3,
        contentHash: HASH,
        createdBy: USER_ID,
        metadata: { reuploadedAt: expect.any(String) },
      }),
    )
  })

  it('stores the new bytes as a file of their own and leaves the previous file to the version that names it', async () => {
    await upload()

    expect(storedIds()).toHaveLength(1)
    expect(storedIds()[0]).not.toBe(EXISTING_FILE)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('declares the document again under the kept id and records the replacement', async () => {
    await upload()

    expect(declareDocuments).toHaveBeenCalledWith(ORG_ID, ['doc-existing'])
    const event = vi.mocked(recordAuditEvent).mock.calls.at(-1)?.[0]
    expect(event?.targetId).toBe('doc-existing')
    expect(event?.metadata).toMatchObject({ replaced: true, fileSize: 3 })
  })
})

describe("uploadSessionDocument onto somebody else's quarantined attachment", () => {
  it('is refused like a taken name, nothing is written, and the bytes it stored are forgotten', async () => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValue({
      ...existing,
      scope: 'session',
      projectId: null,
      createdBy: 'user-other',
      status: 'quarantined',
    })

    await expect(upload()).rejects.toBeInstanceOf(ConflictError)

    expect(replaceDocumentFile).not.toHaveBeenCalled()
    expect(forgotten()).toEqual(storedIds())
  })
})

describe('uploadSessionDocument screens the folders the file came from', () => {
  it('refuses a file because of its origin folder, before anything is stored', async () => {
    const error = await uploadSessionDocument(
      session,
      { conversationId: CONVERSATION_ID, file: file('scan_0042.pdf'), originPath: 'Akt/Personalunterlagen/scan_0042.pdf' },
      REQUEST,
    ).catch((caught: unknown) => caught)

    expect(error).toMatchObject({
      code: 'UPLOAD_SCREENED',
      details: { matches: [{ term: 'Personal', segment: 'Personalunterlagen', kind: 'folder' }] },
    })
    expect(insertDocument).not.toHaveBeenCalled()
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('lets the same file through without a path', async () => {
    await upload('scan_0042.pdf')
    expect(insertDocument).toHaveBeenCalled()
  })
})

describe('uploadSessionDocument, when the shelf changes under the probe', () => {
  it('retries a lost first-upload race as a new version of the winner, with the one file it stored', async () => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValueOnce(null).mockResolvedValueOnce(existing)
    vi.mocked(insertDocument).mockRejectedValueOnce(new LiveFilenameTakenError('brandschutz.pdf'))

    const result = await upload()

    expect(result.documentId).toBe('doc-existing')
    expect(insertDocument).toHaveBeenCalledTimes(1)
    expect(replaceDocumentFile).toHaveBeenCalledTimes(1)
    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(vi.mocked(replaceDocumentFile).mock.calls[0][2]).toMatchObject({ fileId: storedIds()[0] })
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('retries a re-upload of a just-deleted attachment as a first upload', async () => {
    vi.mocked(findLiveDocumentByFilename).mockResolvedValueOnce(existing).mockResolvedValueOnce(null)
    vi.mocked(replaceDocumentFile).mockRejectedValueOnce(new ReplacedDocumentGoneError('doc-existing'))

    const result = await upload()

    expect(result.documentId).not.toBe('doc-existing')
    expect(insertDocument).toHaveBeenCalledWith(expect.objectContaining({ id: result.documentId, scope: 'session', fileId: storedIds()[0] }))
    expect(files.upload).toHaveBeenCalledTimes(1)
  })

  it('answers 409 when the shelf keeps changing under the request, after a few tries, and forgets the file', async () => {
    for (let lost = 0; lost < RACED_UPLOAD_ATTEMPTS; lost += 1) {
      vi.mocked(insertDocument).mockRejectedValueOnce(new LiveFilenameTakenError('brandschutz.pdf'))
    }

    const error = await upload().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ConflictError)
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(forgotten()).toEqual(storedIds())
  })
})

describe('uploadSessionDocument, when the attachment is deleted mid-upload', () => {
  it('answers 409, forgets the stored file, and neither declares nor audits', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValueOnce(null)

    await expect(upload('neu.pdf')).rejects.toMatchObject({ status: 409, details: { reason: 'deleted_during_upload' } })

    expect(forgotten()).toEqual(storedIds())
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('deleteSessionDocument under a legal hold', () => {
  const attached = {
    ...existing,
    conversationId: CONVERSATION_ID,
    collectionName: CONVERSATION_ID,
    filename: 'brandschutz.pdf',
  }

  it('refuses with a 409 after the access check and before anything is forgotten', async () => {
    vi.mocked(findSessionDocument).mockResolvedValue(attached as never)
    vi.mocked(isCoveredByActiveHold).mockResolvedValueOnce(true)

    const error = await deleteSessionDocument(session, 'doc-existing', REQUEST).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ConflictError)
    expect(requireResourceAccess).toHaveBeenCalledWith(session, 'conversation', CONVERSATION_ID, 'collaborator')
    expect(isCoveredByActiveHold).toHaveBeenCalledWith(ORG_ID, 'document', 'doc-existing')
    expect(eraseDocument).not.toHaveBeenCalled()
    expect(deleteSessionDocumentRow).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('deleteSessionDocument erases the row, and its files after it', () => {
  const attached = {
    ...existing,
    conversationId: CONVERSATION_ID,
    collectionName: CONVERSATION_ID,
    filename: 'brandschutz.pdf',
    authoredBy: 'user',
  }

  beforeEach(() => {
    vi.mocked(findSessionDocument).mockResolvedValue(attached as never)
  })

  it('deletes the attachment row through the erase, in its transaction, and audits', async () => {
    const tx = { tx: true }
    vi.mocked(eraseDocument).mockImplementation(async (_id, _org, deleteRow) => {
      await deleteRow(tx as never)
    })

    await deleteSessionDocument(session, 'doc-existing', REQUEST)

    expect(eraseDocument).toHaveBeenCalledWith('doc-existing', ORG_ID, expect.any(Function))
    expect(deleteSessionDocumentRow).toHaveBeenCalledWith('doc-existing', ORG_ID, CONVERSATION_ID, tx)
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'session.document.deleted', targetId: 'doc-existing' }))
  })

  it('audits nothing when the erase does not delete the row', async () => {
    vi.mocked(eraseDocument).mockRejectedValue(new Error('connection lost'))

    await expect(deleteSessionDocument(session, 'doc-existing', REQUEST)).rejects.toThrow('connection lost')

    expect(recordAuditEvent).not.toHaveBeenCalled()
  })
})

describe('listSessionDocuments and a quarantined attachment (ADR-0086)', () => {
  beforeEach(() => {
    vi.mocked(listSessionDocumentRows).mockResolvedValue([])
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([])
  })

  it("keeps a participant to the quarantined files they attached: only the organization's admins review a chat's", async () => {
    const participant = { ...session, permissions: [] } as unknown as AuthorizedSession
    await listSessionDocuments(participant, 'conv_1')
    expect(listSessionDocumentRows).toHaveBeenCalledWith('conv_1', ORG_ID, { kind: 'member', userId: USER_ID }, 100)
  })

  it('narrows again after the reconcile turns a row quarantined', async () => {
    const row = (id: string, createdBy: string) =>
      ({ id, filename: `${id}.pdf`, status: 'pending', createdBy, metadata: null }) as never
    vi.mocked(listSessionDocumentRows).mockResolvedValue([row('mine', USER_ID), row('theirs', 'user-other')])
    vi.mocked(reconcileDocumentStatuses).mockImplementation(async (rows) =>
      rows.map((r) => ({ ...r, status: 'quarantined' }))
    )
    const participant = { ...session, permissions: [] } as unknown as AuthorizedSession

    const { documents } = await listSessionDocuments(participant, 'conv_1')

    expect(documents.map((doc) => doc.id)).toEqual(['mine'])
    expect(documents[0]).not.toHaveProperty('createdBy')
  })

  it('answers what a chat shows of an attachment, not who holds it or how its reading failed', async () => {
    const row = {
      id: 'once',
      filename: 'once.pdf',
      status: 'failed',
      createdBy: USER_ID,
      createdAt: new Date('2026-12-01T08:00:00Z'),
      metadata: null,
      scope: 'session',
      projectId: null,
      ownerUserId: USER_ID,
      ingestFailureCategory: 'service_down',
      ingestRetryable: true,
    }
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([row as never])

    const { documents } = await listSessionDocuments(session, 'conv_1')

    expect(Object.keys(documents[0]!).sort()).toEqual(['createdAt', 'filename', 'id', 'quarantine', 'status', 'uploadedAt'])
  })

  it('dates an attachment by its last upload, so the newest stays the newest after a reload', async () => {
    const createdAt = new Date('2026-12-01T08:00:00Z')
    const row = (id: string, metadata: unknown) =>
      ({ id, filename: `${id}.pdf`, status: 'completed', createdBy: USER_ID, createdAt, metadata }) as never
    vi.mocked(reconcileDocumentStatuses).mockResolvedValue([
      row('once', null),
      row('again', { reuploadedAt: '2026-12-02T08:00:00.000Z' }),
    ])

    const { documents } = await listSessionDocuments(session, 'conv_1')

    expect(documents.map((doc) => doc.uploadedAt)).toEqual([createdAt, '2026-12-02T08:00:00.000Z'])
  })

  it("lists every attachment to an organization's admin", async () => {
    const admin = { ...session, permissions: ['org:projects:administer'] } as unknown as AuthorizedSession
    await listSessionDocuments(admin, 'conv_1')
    expect(listSessionDocumentRows).toHaveBeenCalledWith('conv_1', ORG_ID, { kind: 'reviewer' }, 100)
  })
})
