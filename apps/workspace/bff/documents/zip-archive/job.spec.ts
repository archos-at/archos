/**
 * @vitest-environment node
 */
import { unzipSync, strFromU8 } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const session = { userId: 'user-1', email: 'lena@example.test', organizationId: 'org-1' } as AuthorizedSession

vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSession: vi.fn() }))
vi.mock('./plan', async (importOriginal) => ({ ...(await importOriginal<typeof import('./plan')>()), planZip: vi.fn() }))
vi.mock('./storage', () => ({
  zipObjectFor: vi.fn(async (organizationId: string, jobId: string) => ({ bucket: 'grid-org-1', key: `org/${organizationId}/zip-downloads/${jobId}.zip` })),
  beginZipUpload: vi.fn(async () => 'upload-1'),
  putZipPart: vi.fn(async (_object: unknown, _uploadId: string, partNumber: number) => ({ partNumber, etag: `e${partNumber}` })),
  completeZipUpload: vi.fn(async () => undefined),
  abortZipUpload: vi.fn(async () => undefined),
  deleteZipObject: vi.fn(async () => undefined),
  zipEntryOf: vi.fn(),
}))

import { NotFoundError } from '@/lib/api/errors'
import { resolvePinnedRequesterSession } from '@/lib/auth/pinned-session'
import type { DocumentsZipPayload } from '@/lib/jobs-queue/types'
import { runDocumentsZipJob } from './job'
import { planZip, ZipRefusedError } from './plan'
import { abortZipUpload, beginZipUpload, completeZipUpload, deleteZipObject, putZipPart, zipEntryOf } from './storage'

const ZIP_ID = '2b1f7c1e-6d1a-4c55-9b0e-8f7a2a1c3d4e'

const payload = (over: Partial<DocumentsZipPayload> = {}): DocumentsZipPayload => ({
  zipId: ZIP_ID,
  request: { scope: 'office_shelf', folderId: '7c0e2a4b-1f3d-4e5a-8b6c-9d0e1f2a3b4c' },
  requester: { userId: 'user-1', email: 'lena@example.test', organizationMembershipId: 'om-1', role: 'member', permissions: [] },
  phase: 'build',
  filename: null,
  bucket: null,
  key: null,
  files: 0,
  expiresAt: null,
  reason: null,
  ...over,
})

const bytes = (value: string) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(value))
      controller.close()
    },
  })

const archiveWritten = (): Record<string, Uint8Array> => {
  const bodies = vi.mocked(putZipPart).mock.calls.map((call) => call[3])
  const out = new Uint8Array(bodies.reduce((sum, body) => sum + body.byteLength, 0))
  let at = 0
  for (const body of bodies) {
    out.set(body, at)
    at += body.byteLength
  }
  return unzipSync(out)
}

describe('runDocumentsZipJob', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(session)
    vi.mocked(planZip).mockResolvedValue({
      name: 'Pläne.zip',
      bytes: 20,
      directories: ['Pläne'],
      entries: [
        { documentId: 'doc-a', path: 'Pläne/a.pdf', size: 10 },
        { documentId: 'doc-gone', path: 'Pläne/gone.pdf', size: 10 },
      ],
    })
    vi.mocked(zipEntryOf).mockImplementation(async (_session, documentId) => {
      if (documentId === 'doc-gone') throw new NotFoundError()
      return bytes(`bytes of ${documentId}`)
    })
  })

  it('writes the archive as the person who asked, skips a file gone since, and keeps the object for its hour', async () => {
    const before = Date.now()
    const result = await runDocumentsZipJob({ organizationId: 'org-1', payload: payload() })
    expect(planZip).toHaveBeenCalledWith(session, payload().request)
    expect(zipEntryOf).toHaveBeenCalledWith(session, 'doc-a')
    expect(completeZipUpload).toHaveBeenCalledWith({ bucket: 'grid-org-1', key: `org/org-1/zip-downloads/${ZIP_ID}.zip` }, 'upload-1', [{ partNumber: 1, etag: 'e1' }])
    const files = archiveWritten()
    expect(Object.keys(files).sort()).toEqual(['Pläne/', 'Pläne/a.pdf'])
    expect(strFromU8(files['Pläne/a.pdf'])).toBe('bytes of doc-a')
    expect(result.done).toBe(false)
    expect(result.payload).toMatchObject({ phase: 'ready', filename: 'Pläne.zip', files: 1, bucket: 'grid-org-1' })
    expect(result.notBefore!.getTime() - before).toBeGreaterThanOrEqual(3_600_000)
    expect(result.payload.expiresAt).toBe(result.notBefore!.toISOString())
  })

  it('records a request over the cap as failed with its reason, and starts no upload', async () => {
    vi.mocked(planZip).mockRejectedValue(new ZipRefusedError('too-many-files', 'too many'))
    const result = await runDocumentsZipJob({ organizationId: 'org-1', payload: payload() })
    expect(result.payload).toMatchObject({ phase: 'failed', reason: 'too-many-files' })
    expect(beginZipUpload).not.toHaveBeenCalled()
  })

  it('aborts the upload when a read fails, so the attempt is retried from the start', async () => {
    vi.mocked(zipEntryOf).mockRejectedValue(new Error('storage down'))
    await expect(runDocumentsZipJob({ organizationId: 'org-1', payload: payload() })).rejects.toThrow('storage down')
    expect(abortZipUpload).toHaveBeenCalled()
    expect(completeZipUpload).not.toHaveBeenCalled()
  })

  it('deletes the archive once its hour is over, whoever asked for it', async () => {
    const ready = payload({ phase: 'ready', bucket: 'grid-org-1', key: 'org/org-1/zip-downloads/x.zip', filename: 'Pläne.zip' })
    const result = await runDocumentsZipJob({ organizationId: 'org-1', payload: ready })
    expect(deleteZipObject).toHaveBeenCalledWith({ bucket: 'grid-org-1', key: 'org/org-1/zip-downloads/x.zip' })
    expect(resolvePinnedRequesterSession).not.toHaveBeenCalled()
    expect(result.done).toBe(true)
  })

  it('ends without writing when the person has left the organization', async () => {
    vi.mocked(resolvePinnedRequesterSession).mockResolvedValue(null)
    const result = await runDocumentsZipJob({ organizationId: 'org-1', payload: payload() })
    expect(result.done).toBe(true)
    expect(planZip).not.toHaveBeenCalled()
  })
})
