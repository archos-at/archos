/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ upload: vi.fn(), copy: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))

const getStorageQuotaBytes = vi.fn()
vi.mock('./service', () => ({
  getStorageQuotaBytes: (...args: unknown[]) => getStorageQuotaBytes(...args),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))

const insertDocument = vi.fn()
vi.mock('@/lib/documents/repository', () => ({ insertDocument: (...args: unknown[]) => insertDocument(...args) }))

const publishShelfChanged = vi.fn()
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: (...args: unknown[]) => publishShelfChanged(...args) }))

import { InsufficientStorageError, PayloadTooLargeError } from '@/lib/api/errors'
import type { NewDocument } from '@/lib/db/schema/documents'
import { FilesRefusal } from '@/lib/files/client'
import { admitDocument, admitOrForget, copyFile, forgetFile, storeFile } from './admission'

const ORG = 'org-1'
const PROJECT = { scope: 'project', projectId: 'proj-1', conversationId: null, ownerUserId: null } as const
const SHA = 'ab'.repeat(32)
const answered = (id: string) => ({ id, home: 'project.proj-1', media: 'application/pdf', size: 3, sha256: SHA, created: '2026-12-08T00:00:00Z' })
const refusal = (status: number, refused: FilesRefusal['refused']) => new FilesRefusal('upload', status, refused)

const ROW = {
  id: 'doc-1',
  organizationId: ORG,
  scope: 'project',
  projectId: 'proj-1',
  fileId: '00000000-0000-4000-8000-0000000000aa',
  fileSize: 3,
} as unknown as NewDocument

beforeEach(() => {
  vi.clearAllMocks()
  getStorageQuotaBytes.mockResolvedValue(1_000)
  files.upload.mockImplementation(async (_org: string, id: string) => answered(id))
  files.copy.mockImplementation(async (_org: string, id: string) => answered(id))
  files.forgetFile.mockResolvedValue(undefined)
  insertDocument.mockResolvedValue(undefined)
})

describe('storeFile', () => {
  it('stores the bytes in the home of the shelf, under the quota of the organisation, and answers what the service measured', async () => {
    const body = new Blob(['abc'])

    const stored = await storeFile(ORG, PROJECT, { body, contentType: 'application/pdf' })

    expect(files.upload).toHaveBeenCalledTimes(1)
    const [organizationId, fileId, sent] = files.upload.mock.calls[0]
    expect(organizationId).toBe(ORG)
    expect(sent).toEqual({ home: 'project.proj-1', limit: 1_000, contentType: 'application/pdf', body })
    expect(stored).toEqual({ fileId, fileSize: 3, contentHash: `sha256:${SHA}`, contentType: 'application/pdf' })
  })

  it('names a new file each time, so a retry never meets the id of an earlier attempt', async () => {
    const first = await storeFile(ORG, PROJECT, { body: new Blob(['abc']), contentType: null })
    const second = await storeFile(ORG, PROJECT, { body: new Blob(['abc']), contentType: null })

    expect(first.fileId).not.toBe(second.fileId)
    expect(files.upload.mock.calls[0][2].contentType).toBe('application/octet-stream')
  })

  it('passes no limit for an organisation without a quota', async () => {
    getStorageQuotaBytes.mockResolvedValue(null)

    await storeFile(ORG, PROJECT, { body: new Uint8Array([1, 2, 3]), contentType: 'text/markdown' })

    expect(files.upload.mock.calls[0][2].limit).toBeUndefined()
  })

  it('raises the limit by the bytes a rewrite releases, so a draft is charged only what it grows', async () => {
    await storeFile(ORG, PROJECT, { body: new Uint8Array([1, 2, 3]), contentType: 'text/markdown' }, { releasedBytes: 40 })

    expect(files.upload.mock.calls[0][2].limit).toBe(1_040)
  })

  it('reports the quota of the organisation when the service says the limit is reached', async () => {
    files.upload.mockRejectedValue(refusal(507, { error: 'over_limit', message: 'over the limit', used: 999, limit: 1_040 }))

    const error = await storeFile(ORG, PROJECT, { body: new Blob(['abc']), contentType: null }, { releasedBytes: 40 }).catch(
      (thrown: unknown) => thrown,
    )

    expect(error).toBeInstanceOf(InsufficientStorageError)
    expect((error as InsufficientStorageError).details).toEqual({ quotaBytes: 1_000, usedBytes: 999, requestedBytes: 3 })
  })

  it('reports a file the service finds too large as too large', async () => {
    files.upload.mockRejectedValue(refusal(413, { error: 'too_large', message: 'too large' }))

    await expect(storeFile(ORG, PROJECT, { body: new Blob(['abc']), contentType: null })).rejects.toBeInstanceOf(PayloadTooLargeError)
  })

  it('lets any other refusal through as it is', async () => {
    const down = refusal(503, { error: 'unavailable', message: 'down' })
    files.upload.mockRejectedValue(down)

    await expect(storeFile(ORG, PROJECT, { body: new Blob(['abc']), contentType: null })).rejects.toBe(down)
  })
})

describe('copyFile', () => {
  it('copies inside the service into the home of the target shelf, under the same quota', async () => {
    const source = { fileId: '00000000-0000-4000-8000-0000000000bb', fileSize: 3 }

    const stored = await copyFile(ORG, { scope: 'office_shelf', projectId: null, conversationId: null, ownerUserId: null }, source)

    const [organizationId, fileId, sent] = files.copy.mock.calls[0]
    expect(organizationId).toBe(ORG)
    expect(sent).toEqual({ from: source.fileId, home: 'office', limit: 1_000 })
    expect(fileId).not.toBe(source.fileId)
    expect(stored).toEqual({ fileId, fileSize: 3, contentHash: `sha256:${SHA}`, contentType: 'application/pdf' })
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('refuses a copy the quota has no room for', async () => {
    files.copy.mockRejectedValue(refusal(507, { error: 'over_limit', message: 'over the limit', used: 1_000, limit: 1_000 }))

    await expect(copyFile(ORG, PROJECT, { fileId: 'f', fileSize: 7 })).rejects.toMatchObject({
      details: { quotaBytes: 1_000, usedBytes: 1_000, requestedBytes: 7 },
    })
  })
})

describe('forgetFile', () => {
  it('asks the service to forget the file', async () => {
    await forgetFile(ORG, ROW.fileId)

    expect(files.forgetFile).toHaveBeenCalledWith(ORG, ROW.fileId)
  })

  it('does not fail the caller when the service cannot forget it now', async () => {
    files.forgetFile.mockRejectedValue(new Error('service down'))
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(forgetFile(ORG, ROW.fileId)).resolves.toBeUndefined()

    expect(warned).toHaveBeenCalled()
    warned.mockRestore()
  })
})

describe('admitDocument', () => {
  it('writes the row and tells the shelf it changed', async () => {
    await admitDocument(ROW)

    expect(insertDocument).toHaveBeenCalledWith(ROW)
    expect(publishShelfChanged).toHaveBeenCalledWith(ORG, { kind: 'project', projectId: 'proj-1' })
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('leaves the file alone when the row cannot be written, for a caller that retries with it', async () => {
    insertDocument.mockRejectedValue(new Error('deadlock detected'))

    await expect(admitDocument(ROW)).rejects.toThrow('deadlock detected')

    expect(files.forgetFile).not.toHaveBeenCalled()
    expect(publishShelfChanged).not.toHaveBeenCalled()
  })
})

describe('admitOrForget', () => {
  it('keeps the file when the row is written', async () => {
    await admitOrForget(ROW)

    expect(insertDocument).toHaveBeenCalledWith(ROW)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('forgets the file it was given when the row cannot be written, and rethrows the reason', async () => {
    const failure = new Error('deadlock detected')
    insertDocument.mockRejectedValue(failure)

    await expect(admitOrForget(ROW)).rejects.toBe(failure)

    expect(files.forgetFile).toHaveBeenCalledWith(ORG, ROW.fileId)
  })

  it('still reports why the row failed when forgetting fails too', async () => {
    const failure = new Error('deadlock detected')
    insertDocument.mockRejectedValue(failure)
    files.forgetFile.mockRejectedValue(new Error('service down'))
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(admitOrForget(ROW)).rejects.toBe(failure)

    warned.mockRestore()
  })
})
