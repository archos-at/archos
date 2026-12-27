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
  checkZipDownload: vi.fn().mockResolvedValue({ files: 2, pages: 0, bytes: 20, filename: 'Auswahl.zip' }),
}))

import { ApiError } from '@/lib/api/errors'
import { checkZipDownload } from '@/lib/documents/zip-archive/service'
import { POST } from './route'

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

  it('names the reason a selection is over the cap', async () => {
    vi.mocked(checkZipDownload).mockRejectedValueOnce(new ApiError(413, 'ZIP_REFUSED', 'over the cap', { reason: 'too-many-files' }))
    const res = await post({ scope: 'personal', folderId: DOC })
    expect(res.status).toBe(413)
    expect((await res.json()).details).toMatchObject({ reason: 'too-many-files' })
  })

  it('refuses a project shelf without its project, and a name that holds a path', async () => {
    expect((await post({ scope: 'project', folderId: DOC })).status).toBe(400)
    expect((await post({ scope: 'personal', documentIds: [DOC], name: '../x' })).status).toBe(400)
    expect(checkZipDownload).not.toHaveBeenCalled()
  })
})
