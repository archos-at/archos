/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/authz/decide', () => ({ can: vi.fn(async () => true) }))
vi.mock('@/lib/file-server/service', () => ({ linkedFolders: vi.fn() }))
vi.mock('@/lib/file-server/connection-service', () => ({ linkFolder: vi.fn(), unlinkFolder: vi.fn() }))

import { linkFolder, unlinkFolder } from '@/lib/file-server/connection-service'
import { onlyAdministrators } from '@/lib/file-server/errors'
import { linkedFolders } from '@/lib/file-server/service'
import type { LinkedFolder } from '@/lib/file-server/wire'
import { DELETE, GET, PUT } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const LINK = { serverId: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b', folder: 'Projekte/2024_017 Lindengasse' }
const FOLDER: LinkedFolder = {
  path: '/server/2024_017 Lindengasse',
  name: '2024_017 Lindengasse',
  ...LINK,
  serverName: 'SRV-BUERO',
  connected: true,
  awaySince: null,
  signedOff: false,
  problem: null,
  saves: false,
  linkedAt: '2026-12-01T08:00:00.000Z',
}

const address = `https://office.test/api/projects/${PROJECT}/server-folders`
const params = { params: Promise.resolve({ id: PROJECT }) }
const sent = (method: string, body: unknown) => new Request(address, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

beforeEach(() => vi.clearAllMocks())

describe('/api/projects/[id]/server-folders', () => {
  it('lists the folders of the office’s server this project looks into', async () => {
    vi.mocked(linkedFolders).mockResolvedValue([FOLDER])
    const response = await GET(new Request(address), params)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ folders: [FOLDER], mayKeep: true })
    expect(linkedFolders).toHaveBeenCalledExactlyOnceWith(session, PROJECT)
  })

  it.each([
    { method: 'PUT', call: PUT, service: linkFolder, left: [FOLDER] },
    { method: 'DELETE', call: DELETE, service: unlinkFolder, left: [] },
  ])('answers the folders as they are after $method', async ({ method, call, service, left }) => {
    vi.mocked(service).mockResolvedValue(left)
    const response = await call(sent(method, LINK), params)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ folders: left })
    expect(service).toHaveBeenCalledExactlyOnceWith(session, PROJECT, LINK, expect.any(Request))
  })

  it.each([
    ['a server that is no id', { ...LINK, serverId: 'SRV-BUERO' }],
    ['no folder', { serverId: LINK.serverId, folder: ' ' }],
    ['a folder whose path is too long to store', { ...LINK, folder: 'ä'.repeat(1_001) }],
  ])('refuses %s, and links nothing', async (_, body) => {
    expect((await PUT(sent('PUT', body), params)).status).toBe(400)
    expect((await DELETE(sent('DELETE', body), params)).status).toBe(400)
    expect(linkFolder).not.toHaveBeenCalled()
    expect(unlinkFolder).not.toHaveBeenCalled()
  })

  it('tells a member that only an administrator links', async () => {
    vi.mocked(linkFolder).mockRejectedValue(onlyAdministrators())
    expect((await PUT(sent('PUT', LINK), params)).status).toBe(403)
  })
})
