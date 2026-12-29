/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/service', () => ({ saveToServer: vi.fn() }))

import { savesNothing } from '@/lib/file-server/errors'
import { saveToServer } from '@/lib/file-server/service'
import { POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const DOCUMENT = '8a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c'
const FOLDER = '/server/2024_017 Lindengasse/Protokolle'

const save = (body: unknown) =>
  POST(new Request(`https://office.test/api/projects/${PROJECT}/server-files/save`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: PROJECT }),
  })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/projects/[id]/server-files/save', () => {
  it('answers the new file on the server', async () => {
    const saved = { path: `${FOLDER}/Protokoll 15.pdf`, name: 'Protokoll 15.pdf', size: 4_096, modified: '2026-12-18T09:00:00.000Z' }
    vi.mocked(saveToServer).mockResolvedValue(saved)
    const asked = { documentId: DOCUMENT, path: FOLDER, name: 'Protokoll 15.pdf' }
    const response = await save(asked)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual(saved)
    expect(saveToServer).toHaveBeenCalledExactlyOnceWith(session, PROJECT, asked, expect.any(Request))
  })

  it.each([
    ['a document that is no id', { documentId: 'Protokoll 15', path: FOLDER }],
    ['a folder that is not on the office’s server', { documentId: DOCUMENT, path: '/project/Protokolle' }],
    ['a name that leads into another folder', { documentId: DOCUMENT, path: FOLDER, name: '../Protokoll 15.pdf' }],
  ])('refuses %s, and saves nothing', async (_, body) => {
    expect((await save(body)).status).toBe(400)
    expect(saveToServer).not.toHaveBeenCalled()
  })

  it('says that the office allows no new files there', async () => {
    vi.mocked(saveToServer).mockRejectedValue(savesNothing('SRV-BUERO', 'Projekte/2024_017 Lindengasse'))
    const response = await save({ documentId: DOCUMENT, path: FOLDER })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ details: { reason: 'saving_not_allowed' } })
  })
})
