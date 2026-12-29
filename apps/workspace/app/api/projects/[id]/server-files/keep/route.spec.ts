/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/service', () => ({ keepServerFiles: vi.fn() }))

import { keepServerFiles } from '@/lib/file-server/service'
import { KEEP_PATHS, type KeptFiles } from '@/lib/file-server/wire'
import { POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const FOLDER = '7c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'
const PATH = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'

const keep = (body: unknown) =>
  POST(new Request(`https://office.test/api/projects/${PROJECT}/server-files/keep`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: PROJECT }),
  })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/projects/[id]/server-files/keep', () => {
  it('answers what became of each file, also when one failed', async () => {
    const answer: KeptFiles = {
      files: [
        { path: PATH, status: 'kept', documentId: 'doc_1', name: 'S-101_D.pdf' },
        { path: '/server/2024_017 Lindengasse/leer.pdf', status: 'failed', documentId: null, name: 'leer.pdf', reason: 'is empty' },
      ],
    }
    vi.mocked(keepServerFiles).mockResolvedValue(answer)
    const asked = { paths: answer.files.map(({ path }) => path), folderId: FOLDER }
    const response = await keep(asked)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(answer)
    expect(keepServerFiles).toHaveBeenCalledExactlyOnceWith(session, PROJECT, asked, expect.any(Request))
  })

  it.each([
    ['no file', { paths: [] }],
    ['more files than one request takes', { paths: Array.from({ length: KEEP_PATHS + 1 }, (_, at) => `/server/2024_017 Lindengasse/${at}.pdf`) }],
    ['a file that is not on the office’s server', { paths: [PATH, '/etc/passwd'] }],
    ['a folder that is no id', { paths: [PATH], folderId: 'Pläne' }],
  ])('refuses %s, and files nothing', async (_, body) => {
    expect((await keep(body)).status).toBe(400)
    expect(keepServerFiles).not.toHaveBeenCalled()
  })
})
