/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/service', () => ({ filingPlaceFor: vi.fn() }))

import { NotFoundError } from '@/lib/api/errors'
import { filingPlaceFor } from '@/lib/file-server/service'
import { GET } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const FOLDER = '/server/2024_017 Lindengasse/Pläne'
const ask = (query: string) => GET(new Request(`https://office.test/api/projects/${PROJECT}/server-files/destination${query}`), { params: Promise.resolve({ id: PROJECT }) })

beforeEach(() => vi.clearAllMocks())

describe('GET /api/projects/[id]/server-files/destination', () => {
  it('names the folder a copy from there goes into', async () => {
    const place = { folderId: null, path: 'Pläne', isNew: true }
    vi.mocked(filingPlaceFor).mockResolvedValue(place)
    const response = await ask(`?folder=${encodeURIComponent(FOLDER)}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(place)
    expect(filingPlaceFor).toHaveBeenCalledExactlyOnceWith(session, PROJECT, FOLDER)
  })

  it('takes no other question, and knows no project the person does not see', async () => {
    expect((await ask('')).status).toBe(400)
    expect(filingPlaceFor).not.toHaveBeenCalled()
    vi.mocked(filingPlaceFor).mockRejectedValue(new NotFoundError())
    expect((await ask(`?folder=${encodeURIComponent(FOLDER)}`)).status).toBe(404)
  })
})
