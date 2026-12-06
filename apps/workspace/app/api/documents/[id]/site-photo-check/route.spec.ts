/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'admin',
  }),
}))

vi.mock('@/lib/annotations/site-photo', () => ({ checkSitePhoto: vi.fn(), readSitePhotoCheck: vi.fn() }))

import { checkSitePhoto, readSitePhotoCheck } from '@/lib/annotations/site-photo'
import { NotFoundError } from '@/lib/api/errors'
import type { SitePhotoCheck } from '@/lib/annotations/site-photo-wire'
import { GET, POST } from './route'

const URL = 'https://grid.test/api/documents/photo-1/site-photo-check'
const params = { params: Promise.resolve({ id: 'photo-1' }) }
const answer: SitePhotoCheck = { photoId: 'photo-1', outcome: 'checked', marks: [], asked: 3, more: false, leftOut: 0, checkedAt: null }

describe('/api/documents/[id]/site-photo-check', () => {
  beforeEach(() => vi.clearAllMocks())

  it('checks the photo in the path', async () => {
    vi.mocked(checkSitePhoto).mockResolvedValue(answer)

    const response = await POST(new Request(URL, { method: 'POST' }) as unknown as NextRequest, params)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(answer)
    expect(checkSitePhoto).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'photo-1')
  })

  it('reads the photo’s last check', async () => {
    vi.mocked(readSitePhotoCheck).mockResolvedValue({ ...answer, outcome: 'never' })

    const response = await GET(new Request(URL) as unknown as NextRequest, params)

    expect((await response.json()).outcome).toBe('never')
  })

  it('answers 404 for a photo the reader may not see', async () => {
    vi.mocked(checkSitePhoto).mockRejectedValue(new NotFoundError())

    expect((await POST(new Request(URL, { method: 'POST' }) as unknown as NextRequest, params)).status).toBe(404)
  })
})
