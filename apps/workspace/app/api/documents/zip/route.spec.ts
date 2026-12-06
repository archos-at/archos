/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockImplementation(async () => session),
  authzErrorResponse: vi.fn().mockReturnValue(null),
}))

vi.mock('@/lib/documents/zip-archive/service', () => ({
  startZipDownload: vi.fn().mockResolvedValue({ jobId: '2b1f7c1e-6d1a-4c55-9b0e-8f7a2a1c3d4e', files: 2, bytes: 20 }),
}))

vi.mock('@/lib/documents/zip-archive/plan', async () => {
  const { ApiError } = await import('@/lib/api/errors')
  return {
    ZipRefusedError: class extends ApiError {
      constructor(reason: string) {
        super(413, 'ZIP_REFUSED', 'over the cap', { reason, maxFiles: 1000, maxBytes: 1024 ** 3 })
      }
    },
  }
})

import { ZipRefusedError } from '@/lib/documents/zip-archive/plan'
import { startZipDownload } from '@/lib/documents/zip-archive/service'
import { POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const DOC = '7c0e2a4b-1f3d-4e5a-8b6c-9d0e1f2a3b4c'

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/documents/zip', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    }),
    { params: Promise.resolve({}) }
  )

describe('POST /api/documents/zip', () => {
  beforeEach(() => vi.clearAllMocks())

  it('starts the ZIP of a selection as the caller and answers 202 with the job', async () => {
    const res = await post({ scope: 'project', projectId: PROJECT, documentIds: [DOC], name: 'Auswahl' })
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ jobId: '2b1f7c1e-6d1a-4c55-9b0e-8f7a2a1c3d4e', files: 2, bytes: 20 })
    expect(startZipDownload).toHaveBeenCalledWith(session, { scope: 'project', projectId: PROJECT, documentIds: [DOC], name: 'Auswahl' })
  })

  it('takes the selected folders beside the selected files, and refuses a selection of neither', async () => {
    const res = await post({ scope: 'personal', documentIds: [], folderIds: [DOC], name: 'Auswahl' })
    expect(res.status).toBe(202)
    expect(startZipDownload).toHaveBeenCalledWith(session, { scope: 'personal', documentIds: [], folderIds: [DOC], name: 'Auswahl' })
    expect((await post({ scope: 'personal', documentIds: [], name: 'Auswahl' })).status).toBe(400)
  })

  it('takes a folder of the office shelf', async () => {
    const res = await post({ scope: 'office_shelf', folderId: DOC })
    expect(res.status).toBe(202)
    expect(startZipDownload).toHaveBeenCalledWith(session, { scope: 'office_shelf', folderId: DOC })
  })

  it('refuses a project shelf without its project, and a name that holds a path', async () => {
    expect((await post({ scope: 'project', folderId: DOC })).status).toBe(400)
    expect((await post({ scope: 'personal', documentIds: [DOC], name: '../x' })).status).toBe(400)
    expect(startZipDownload).not.toHaveBeenCalled()
  })

  it('says plainly when the request is over the cap', async () => {
    vi.mocked(startZipDownload).mockRejectedValueOnce(new ZipRefusedError('too-large', 'too large'))
    const res = await post({ scope: 'personal', folderId: DOC })
    expect(res.status).toBe(413)
    expect((await res.json()).details).toMatchObject({ reason: 'too-large', maxFiles: 1000, maxBytes: 1024 ** 3 })
  })
})
