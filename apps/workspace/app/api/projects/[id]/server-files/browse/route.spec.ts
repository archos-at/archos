/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/service', () => ({ browseServer: vi.fn() }))

import { serverAway } from '@/lib/file-server/errors'
import { browseServer } from '@/lib/file-server/service'
import { FILE_SERVER_LIMITS } from '@/lib/file-server/wire'
import { POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const FOLDER = '/server/2024_017 Lindengasse'

const browse = (body: unknown) =>
  POST(new Request(`https://office.test/api/projects/${PROJECT}/server-files/browse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: PROJECT }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(browseServer).mockResolvedValue({ entries: [], total: 0, complete: true })
})

describe('POST /api/projects/[id]/server-files/browse', () => {
  it('asks as the person, about their project, with everything the question says', async () => {
    const question = { how: 'list', path: FOLDER, depth: 20, name_contains: 'schnitt' }
    const response = await browse(question)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ entries: [], total: 0, complete: true })
    expect(browseServer).toHaveBeenCalledExactlyOnceWith(session, PROJECT, question, expect.any(AbortSignal), undefined, 'person')
  })

  it.each([
    ['a question that does not say how', { path: FOLDER }],
    ['more files than one read takes', { how: 'read', paths: Array.from({ length: FILE_SERVER_LIMITS.readPaths + 1 }, (_, at) => `${FOLDER}/${at}.pdf`) }],
    ['a path that is no text', { how: 'list', path: 7 }],
  ])('refuses %s, and asks the server nothing', async (_, body) => {
    expect((await browse(body)).status).toBe(400)
    expect(browseServer).not.toHaveBeenCalled()
  })

  it('says that the server is away, and since when', async () => {
    vi.mocked(browseServer).mockRejectedValue(serverAway('SRV-BUERO', '2026-12-20T08:15:00.000Z'))
    const response = await browse({ how: 'list', path: FOLDER })
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ details: { reason: 'server_away', server: 'SRV-BUERO', since: '2026-12-20T08:15:00.000Z' } })
  })
})
