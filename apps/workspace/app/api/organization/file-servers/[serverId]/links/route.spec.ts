/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/connection-service', () => ({ linkFolders: vi.fn() }))

import { linkFolders } from '@/lib/file-server/connection-service'
import { LINKS_AT_ONCE } from '@/lib/file-server/folder-links'
import { POST } from './route'

const SERVER = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b'
const LINK = { projectId: '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', folder: 'Projekte/2024_017 Lindengasse' }

const link = (links: unknown) =>
  POST(new Request(`https://office.test/api/organization/file-servers/${SERVER}/links`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ links }) }), {
    params: Promise.resolve({ serverId: SERVER }),
  })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/organization/file-servers/[serverId]/links', () => {
  it('answers what was linked and what was not', async () => {
    const gone = { ...LINK, folder: 'Projekte/Weg' }
    const answer = { linked: [LINK], failed: [{ ...gone, reason: 'folder_gone' }] }
    vi.mocked(linkFolders).mockResolvedValue(answer)
    const response = await link([LINK, gone])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(answer)
    expect(linkFolders).toHaveBeenCalledExactlyOnceWith(session, SERVER, [LINK, gone], expect.any(Request))
  })

  it.each([
    ['no link', []],
    ['more links than one request takes', Array.from({ length: LINKS_AT_ONCE + 1 }, (_, at) => ({ ...LINK, folder: `Projekte/${at}` }))],
    ['a project that is no id', [{ ...LINK, projectId: 'Lindengasse' }]],
    ['no folder', [{ ...LINK, folder: '' }]],
  ])('refuses %s, and links nothing', async (_, links) => {
    expect((await link(links)).status).toBe(400)
    expect(linkFolders).not.toHaveBeenCalled()
  })
})
