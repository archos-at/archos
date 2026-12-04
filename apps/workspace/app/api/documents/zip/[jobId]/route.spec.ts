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
  readZipDownload: vi.fn().mockResolvedValue({ state: 'ready', downloadUrl: 'https://storage.test/z', filename: 'Pläne.zip', files: 3 }),
}))

import { NotFoundError } from '@/lib/api/errors'
import { readZipDownload } from '@/lib/documents/zip-archive/service'
import { GET } from './route'

const JOB = '2b1f7c1e-6d1a-4c55-9b0e-8f7a2a1c3d4e'
const get = () => GET(new Request(`http://localhost/api/documents/zip/${JOB}`), { params: Promise.resolve({ jobId: JOB }) })

describe('GET /api/documents/zip/[jobId]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('answers the state of the caller’s ZIP and its link once ready', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ state: 'ready', downloadUrl: 'https://storage.test/z', filename: 'Pläne.zip', files: 3 })
    expect(readZipDownload).toHaveBeenCalledWith(session, JOB)
  })

  it('answers 404 for a ZIP that is gone or someone else’s', async () => {
    vi.mocked(readZipDownload).mockRejectedValueOnce(new NotFoundError())
    expect((await get()).status).toBe(404)
  })
})
