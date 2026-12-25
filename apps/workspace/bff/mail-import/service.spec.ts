/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/documents/shelf-authz', () => ({ requireShelfWrite: vi.fn() }))
vi.mock('@/lib/storage/service', () => ({ assertWithinStorageQuota: vi.fn() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn(async () => ({ jobId: 'job_1' })) }))
vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: { upload: vi.fn(), forgetFile: vi.fn() },
}))
vi.mock('./upload-batch', () => ({ sealImportBatch: vi.fn() }))
vi.mock('./repository', () => ({
  insertMailImport: vi.fn(async (values: object) => ({ ...row(), ...values })),
  findMailImport: vi.fn(),
  listProjectMailImports: vi.fn(async () => ({ rows: [], next: null })),
  findOpenMailImportOf: vi.fn(async () => null),
  updateMailImport: vi.fn(async (_org: string, _id: string, _from: unknown, patch: object) => ({ ...row(), ...patch })),
  recordMailImportPart: vi.fn(async () => ({ recorded: true, replaced: null })),
}))

import { ConflictError, ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { MailImport } from '@/lib/db/schema/mail-imports'
import { decodeDocumentListCursor, encodeDocumentListCursor } from '@/lib/documents/list-cursor'
import { FilesRefusal, files } from '@/lib/files/client'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { MAIL_IMPORT_PART_BYTES } from './config'
import * as repository from './repository'
import { sealImportBatch } from './upload-batch'
import {
  cancelMailImport,
  completeMailImportUpload,
  expectedPartSize,
  listMailImports,
  missingParts,
  putMailImportPart,
  resumeMailImportUpload,
  startMailImport,
} from './service'

const PART = MAIL_IMPORT_PART_BYTES
const FIRST = 'aaaaaaaa-0000-4000-8000-000000000001'
const SECOND = 'aaaaaaaa-0000-4000-8000-000000000002'
const THIRD = 'aaaaaaaa-0000-4000-8000-000000000003'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const session: AuthorizedSession = {
  userId: 'user_anna',
  email: 'anna@buero.test',
  name: 'Anna',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: ['mail-import'],
}

function row(overrides: Partial<MailImport> = {}): MailImport {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    organizationId: 'org_1',
    projectId: '22222222-2222-4222-8222-222222222222',
    userId: 'user_anna',
    userEmail: 'anna@buero.test',
    filename: 'Büro 2019.pst',
    sizeBytes: PART * 2 + 10,
    status: 'uploading',
    partFileIds: [],
    stagingDeletedAt: null,
    rootFolderId: null,
    totalItems: null,
    nextPosition: 0,
    inflightPosition: null,
    inflightFolderId: null,
    mailsFiled: 0,
    filesFiled: 0,
    itemsSkipped: 0,
    filesSkipped: 0,
    threadsCreated: 0,
    threadsAppended: 0,
    alreadyInProject: 0,
    skippedSamples: [],
    failureStreak: 0,
    errorCode: null,
    lastError: null,
    createdAt: new Date('2026-10-08T10:00:00Z'),
    updatedAt: new Date('2026-10-08T10:00:00Z'),
    completedAt: null,
    ...overrides,
  }
}

const PROJECT = row().projectId
const IMPORT = row().id

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.stubEnv('REQUIRE_AUTH', 'true')
})

describe('the part arithmetic', () => {
  it('sends full parts and one short last part', () => {
    const size = PART * 2 + 10
    expect(expectedPartSize(size, 1)).toBe(PART)
    expect(expectedPartSize(size, 3)).toBe(10)
    expect(() => expectedPartSize(size, 4)).toThrow()
    expect(() => expectedPartSize(size, 0)).toThrow()
  })

  it('names a part no file is held for as missing', () => {
    const size = PART * 2 + 10
    expect(missingParts(size, [FIRST, null, THIRD])).toEqual([2])
    expect(missingParts(size, [FIRST])).toEqual([2, 3])
  })
})

describe('startMailImport', () => {
  it('refuses when the organization has not been granted the import', async () => {
    const withoutFlag = { ...session, featureFlags: [] }
    await expect(startMailImport(withoutFlag, PROJECT, { filename: 'a.pst', sizeBytes: 10 })).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('takes only Outlook archives, and only up to the ceiling', async () => {
    await expect(startMailImport(session, PROJECT, { filename: 'a.zip', sizeBytes: 10 })).rejects.toThrow(/Outlook/)
    vi.stubEnv('MAIL_IMPORT_MAX_BYTES', '100')
    try {
      await expect(startMailImport(session, PROJECT, { filename: 'a.pst', sizeBytes: 101 })).rejects.toThrow(/maximum/)
    } finally {
      vi.unstubAllEnvs()
      vi.stubEnv('REQUIRE_AUTH', 'true')
    }
  })

  it('refuses a second open import of the same person in the project, naming the open one', async () => {
    vi.mocked(repository.findOpenMailImportOf).mockResolvedValueOnce(row({ status: 'importing' }))
    const refusal = startMailImport(session, PROJECT, { filename: 'b.ost', sizeBytes: 10 })
    await expect(refusal).rejects.toBeInstanceOf(ConflictError)
    await expect(refusal).rejects.toMatchObject({ details: { importId: IMPORT } })
    expect(repository.findOpenMailImportOf).toHaveBeenCalledWith('org_1', PROJECT, 'user_anna')
    expect(repository.listProjectMailImports).not.toHaveBeenCalled()
    expect(repository.insertMailImport).not.toHaveBeenCalled()
  })

  it('refuses at the database what the read missed: two tabs starting at once', async () => {
    vi.mocked(repository.insertMailImport).mockResolvedValueOnce(null)
    await expect(startMailImport(session, PROJECT, { filename: 'b.ost', sizeBytes: 10 })).rejects.toBeInstanceOf(ConflictError)
  })

  it('opens the import as a row and plans its parts, storing nothing yet', async () => {
    const plan = await startMailImport(session, PROJECT, { filename: 'Büro 2019.pst', sizeBytes: PART * 2 + 10 })
    expect(vi.mocked(repository.insertMailImport).mock.calls[0][0]).toMatchObject({ projectId: PROJECT, sizeBytes: PART * 2 + 10 })
    expect(files.upload).not.toHaveBeenCalled()
    expect(plan.partCount).toBe(3)
    expect(plan.uploadedParts).toEqual([])
    expect(plan.import).toMatchObject({ status: 'uploading', ownedByViewer: true, cancellable: true })
  })
})

describe('listMailImports', () => {
  const CURSOR = { createdAt: '2026-10-08T10:00:00.000000', id: IMPORT }

  it('answers the first page at the default size, and the cursor of the next', async () => {
    vi.mocked(repository.listProjectMailImports).mockResolvedValueOnce({ rows: [row()], next: CURSOR })
    const list = await listMailImports(session, PROJECT)
    expect(repository.listProjectMailImports).toHaveBeenCalledWith('org_1', PROJECT, { limit: 20, cursor: null })
    expect(list.imports.map((view) => view.id)).toEqual([IMPORT])
    expect(decodeDocumentListCursor(list.nextCursor ?? '')).toEqual(CURSOR)
    expect(list).toMatchObject({ maxSizeBytes: expect.any(Number), partSize: PART })
  })

  it('reads the page after the cursor it was given, at the size asked for', async () => {
    await listMailImports(session, PROJECT, { limit: 5, cursor: encodeDocumentListCursor(CURSOR) })
    expect(repository.listProjectMailImports).toHaveBeenCalledWith('org_1', PROJECT, { limit: 5, cursor: CURSOR })
  })
})

describe('resumeMailImportUpload', () => {
  it('names the parts a file is already held for, so only the rest is sent again', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ partFileIds: [FIRST, null, THIRD] }))
    const plan = await resumeMailImportUpload(session, PROJECT, IMPORT)
    expect(plan).toMatchObject({ partCount: 3, uploadedParts: [1, 3] })
  })
})

describe('putMailImportPart', () => {
  it('refuses a part of the wrong size before writing it', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row())
    const request = new Request('http://x', { method: 'PUT', body: new Uint8Array(11) })
    await expect(putMailImportPart(session, PROJECT, IMPORT, 3, request)).rejects.toThrow(/must be 10 bytes/)
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('stops reading a body without a declared length the moment it passes the part size', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row())
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1
        controller.enqueue(new Uint8Array(8))
      },
    })
    const request = new Request('http://x', { method: 'PUT', body, duplex: 'half' } as RequestInit)
    await expect(putMailImportPart(session, PROJECT, IMPORT, 3, request)).rejects.toThrow(/must be 10 bytes/)
    expect(pulled).toBeLessThanOrEqual(3)
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('answers a part cut short in transit as a 503 the browser retries, and stores nothing', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row())
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(6))
        controller.close()
      },
    })
    const request = new Request('http://x', { method: 'PUT', body, duplex: 'half' } as RequestInit)
    await expect(putMailImportPart(session, PROJECT, IMPORT, 3, request)).rejects.toMatchObject({
      status: 503,
      details: { reason: 'body-truncated', expected: 10, received: 6 },
    })
    expect(files.upload).not.toHaveBeenCalled()
  })

  it("refuses a part of somebody else's import as not found", async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ userId: 'user_other' }))
    const request = new Request('http://x', { method: 'PUT', body: new Uint8Array(10) })
    await expect(putMailImportPart(session, PROJECT, IMPORT, 3, request)).rejects.toThrow(/not found/)
  })

  it('stores an exact part as a file of the project and names it on the import at its number', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row())
    const request = new Request('http://x', { method: 'PUT', body: new Uint8Array(10) })
    await expect(putMailImportPart(session, PROJECT, IMPORT, 3, request)).resolves.toEqual({ partNumber: 3 })
    const [organization, fileId, upload] = vi.mocked(files.upload).mock.calls[0]
    expect(organization).toBe('org_1')
    expect(fileId).toMatch(UUID)
    expect(upload).toMatchObject({ home: `project.${PROJECT}`, contentType: 'application/octet-stream', length: 10 })
    expect(repository.recordMailImportPart).toHaveBeenCalledWith('org_1', IMPORT, 3, fileId)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('forgets the file a part held before, when the part is sent again', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ partFileIds: [null, null, THIRD] }))
    vi.mocked(repository.recordMailImportPart).mockResolvedValueOnce({ recorded: true, replaced: THIRD })
    const request = new Request('http://x', { method: 'PUT', body: new Uint8Array(10) })
    await putMailImportPart(session, PROJECT, IMPORT, 3, request)
    expect(files.forgetFile).toHaveBeenCalledWith('org_1', THIRD)
  })

  it('takes the file back and refuses a part that arrives after the import stopped receiving', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row())
    vi.mocked(repository.recordMailImportPart).mockResolvedValueOnce({ recorded: false, replaced: null })
    const request = new Request('http://x', { method: 'PUT', body: new Uint8Array(10) })
    await expect(putMailImportPart(session, PROJECT, IMPORT, 3, request)).rejects.toBeInstanceOf(ConflictError)
    expect(files.forgetFile).toHaveBeenCalledWith('org_1', vi.mocked(files.upload).mock.calls[0][1])
  })
})

describe('completeMailImportUpload', () => {
  it('refuses while a part is missing, naming it', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ partFileIds: [FIRST] }))
    await expect(completeMailImportUpload(session, PROJECT, IMPORT)).rejects.toMatchObject({
      details: { missingParts: [2, 3] },
    })
    expect(repository.updateMailImport).not.toHaveBeenCalled()
    expect(enqueueJob).not.toHaveBeenCalled()
  })

  it('queues the import whose parts are all held and enqueues its job as bulk work', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ partFileIds: [FIRST, SECOND, THIRD] }))
    vi.mocked(repository.updateMailImport).mockResolvedValueOnce(row({ status: 'queued' }))

    const view = await completeMailImportUpload(session, PROJECT, IMPORT)
    expect(repository.updateMailImport).toHaveBeenCalledWith('org_1', IMPORT, ['uploading'], { status: 'queued' })
    expect(view.status).toBe('queued')
    expect(enqueueJob).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'mail_import',
        organizationId: 'org_1',
        payload: expect.objectContaining({ importId: IMPORT, projectId: PROJECT }),
      }),
    )
  })
})

describe('cancelMailImport', () => {
  it("lets nobody but the owner or a project administrator cancel", async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ userId: 'user_other' }))
    await expect(cancelMailImport(session, PROJECT, IMPORT)).rejects.toBeInstanceOf(ForbiddenError)
  })

  it("lets a project administrator cancel a colleague's import, and says so in the view", async () => {
    const admin = { ...session, userId: 'user_admin', permissions: ['org:projects:administer'] }
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ status: 'importing' }))
    vi.mocked(repository.updateMailImport)
      .mockResolvedValueOnce(row({ status: 'cancelled', completedAt: new Date() }))
    const view = await cancelMailImport(admin, PROJECT, IMPORT)
    expect(view).toMatchObject({ status: 'cancelled', ownedByViewer: false })
    expect(sealImportBatch).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }))
  })

  it('forgets every part file of a cancelled send, and only then marks the staging gone', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ partFileIds: [FIRST, null, THIRD] }))
    vi.mocked(repository.updateMailImport).mockResolvedValueOnce(
      row({ status: 'cancelled', completedAt: new Date(), partFileIds: [FIRST, null, THIRD] }),
    )
    const view = await cancelMailImport(session, PROJECT, IMPORT)
    expect(view.status).toBe('cancelled')
    expect(vi.mocked(files.forgetFile).mock.calls).toEqual([['org_1', FIRST], ['org_1', THIRD]])
    expect(repository.updateMailImport).toHaveBeenLastCalledWith('org_1', IMPORT, expect.anything(), {
      partFileIds: [],
      stagingDeletedAt: expect.any(Date),
    })
  })

  it('answers the cancelled import and keeps its part files named on the row while the service has not forgotten them all', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ partFileIds: [FIRST] }))
    vi.mocked(repository.updateMailImport).mockResolvedValueOnce(row({ status: 'cancelled', completedAt: new Date(), partFileIds: [FIRST] }))
    vi.mocked(files.forgetFile).mockRejectedValueOnce(new FilesRefusal('forget_file', 503, { error: 'unavailable', message: 'down' }))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const view = await cancelMailImport(session, PROJECT, IMPORT)
    expect(view.status).toBe('cancelled')
    expect(repository.updateMailImport).toHaveBeenCalledTimes(1)
    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()
  })

  it('leaves an ended import as it is', async () => {
    vi.mocked(repository.findMailImport).mockResolvedValueOnce(row({ status: 'completed', completedAt: new Date() }))
    await cancelMailImport(session, PROJECT, IMPORT)
    expect(repository.updateMailImport).not.toHaveBeenCalled()
    expect(sealImportBatch).not.toHaveBeenCalled()
  })
})
