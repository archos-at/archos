/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockImplementation(async () => session),
  authzErrorResponse: vi.fn().mockReturnValue(null),
}))

const zip = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { zip },
}))
vi.mock('@/lib/documents/zip-archive/plan', async () => {
  const { ApiError } = await import('@/lib/api/errors')
  return {
    planZip: vi.fn(),
    ZipRefusedError: class extends ApiError {
      constructor(reason: string, message: string) {
        super(reason === 'nothing-to-download' ? 422 : 413, 'ZIP_REFUSED', message, { reason })
      }
    },
  }
})
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn() }))

import { getAccessibleDocument } from '@/lib/documents/access'
import { planZip, ZipRefusedError } from '@/lib/documents/zip-archive/plan'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { FilesRefusal } from '@/lib/files/client'
import { makeDocument } from '@/test-utils/db-fixtures'
import { POST } from './route'

const FOLDER = '7c0e2a4b-1f3d-4e5a-8b6c-9d0e1f2a3b4c'
const FILE = '00000000-0000-4000-8000-0000000000a1'
const doc = makeDocument({ id: 'a', organizationId: 'org-1', fileId: FILE, filename: 'Grundriss.pdf' })

const post = (body: BodyInit, contentType = 'application/x-www-form-urlencoded') =>
  POST(new Request('http://localhost/api/documents/zip/download', { method: 'POST', body, headers: { 'Content-Type': contentType } }), {
    params: Promise.resolve({}),
  })

const asked = (request: unknown) => new URLSearchParams({ request: JSON.stringify(request) }).toString()

describe('POST /api/documents/zip/download', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(planZip).mockResolvedValue({
      name: 'Pläne.zip',
      bytes: 10,
      directories: ['Pläne'],
      entries: [{ documentId: 'a', path: 'Pläne/Grundriss.pdf', size: 10 }],
    })
    vi.mocked(getAccessibleDocument).mockResolvedValue(doc)
    zip.mockImplementation(async () => new Response('PK-archive', { headers: { 'content-type': 'application/zip' } }))
  })

  it('answers the archive the file service packs as a file the browser saves under the folder’s name', async () => {
    const res = await post(asked({ scope: 'personal', folderId: FOLDER }))

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/zip')
    expect(res.headers.get('content-disposition')).toContain("attachment; filename=\"Pl_ne.zip\"; filename*=UTF-8''Pl%C3%A4ne.zip")
    expect(await res.text()).toBe('PK-archive')
    expect(planZip).toHaveBeenCalledWith(session, { scope: 'personal', folderId: FOLDER })
    expect(zip.mock.calls[0].slice(0, 2)).toEqual(['org-1', { entries: [{ file: FILE, path: 'Pläne/Grundriss.pdf' }], directories: ['Pläne'] }])
    expect(recordDocumentAccess).toHaveBeenCalledWith(session, doc, 'download')
  })

  it('names the reason a selection is refused, and packs nothing', async () => {
    vi.mocked(planZip).mockRejectedValue(new ZipRefusedError('too-large', 'A ZIP holds at most 1 GiB'))

    const res = await post(asked({ scope: 'personal', folderId: FOLDER }))

    expect(res.status).toBe(413)
    expect((await res.json()).details).toMatchObject({ reason: 'too-large' })
    expect(zip).not.toHaveBeenCalled()
  })

  it('says 503 while the file service packs no archives', async () => {
    zip.mockRejectedValue(new FilesRefusal('zip', 501, { error: 'not_built', message: 'not built yet' }))
    const notBuilt = await post(asked({ scope: 'personal', folderId: FOLDER }))
    zip.mockRejectedValue(new FilesRefusal('zip', 503, { error: 'unavailable', message: 'down' }))
    const down = await post(asked({ scope: 'personal', folderId: FOLDER }))

    expect(notBuilt.status).toBe(503)
    expect(down.status).toBe(503)
  })

  it('refuses a body that is no form, and a form without a request the route takes', async () => {
    expect((await post(JSON.stringify({ scope: 'personal', folderId: FOLDER }), 'application/json')).status).toBe(400)
    expect((await post('request=%7B')).status).toBe(400)
    expect((await post(asked({ scope: 'project', folderId: FOLDER }))).status).toBe(400)
    expect(planZip).not.toHaveBeenCalled()
  })
})
