/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/service', () => ({ newerOnServer: vi.fn() }))

import { NotFoundError } from '@/lib/api/errors'
import { newerOnServer } from '@/lib/file-server/service'
import { POST } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const ask = () => POST(new Request(`https://office.test/api/projects/${PROJECT}/server-files/newer`, { method: 'POST' }), { params: Promise.resolve({ id: PROJECT }) })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/projects/[id]/server-files/newer', () => {
  it('names the documents with something newer on the server, as the person sees them', async () => {
    const documents = [{ documentId: 'd1', name: 'S-101_D.pdf', path: '/server/2024_017 Lindengasse/S-101_E.pdf', modified: '2026-12-21T08:00:00.000Z', isNextIndex: true }]
    vi.mocked(newerOnServer).mockResolvedValue(documents)
    const response = await ask()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ documents })
    expect(newerOnServer).toHaveBeenCalledExactlyOnceWith(session, PROJECT, expect.any(AbortSignal))
  })

  it('knows no project the person does not see', async () => {
    vi.mocked(newerOnServer).mockRejectedValue(new NotFoundError())
    expect((await ask()).status).toBe(404)
  })
})
