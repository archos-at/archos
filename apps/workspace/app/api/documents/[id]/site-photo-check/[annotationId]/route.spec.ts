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

vi.mock('@/lib/annotations/site-photo', () => ({ decideSitePhotoProposal: vi.fn() }))

import { decideSitePhotoProposal } from '@/lib/annotations/site-photo'
import { ConflictError } from '@/lib/api/errors'
import { POST } from './route'

const URL = 'https://grid.test/api/documents/photo-1/site-photo-check/mark-1'
const params = { params: Promise.resolve({ id: 'photo-1', annotationId: 'mark-1' }) }
const post = (body: unknown) =>
  POST(
    new Request(URL, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) as unknown as NextRequest,
    params
  )

describe('/api/documents/[id]/site-photo-check/[annotationId]', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['close', 'not_yet'] as const)('passes “%s” on for the photo and the mark in the path', async (decision) => {
    vi.mocked(decideSitePhotoProposal).mockResolvedValue({ annotation: { id: 'mark-1' } } as never)

    const response = await post({ decision })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ annotation: { id: 'mark-1' } })
    expect(decideSitePhotoProposal).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' }),
      'photo-1',
      'mark-1',
      decision,
      expect.objectContaining({ kind: 'person' })
    )
  })

  it('refuses a decision it does not know', async () => {
    expect((await post({ decision: 'maybe' })).status).toBe(400)
    expect(decideSitePhotoProposal).not.toHaveBeenCalled()
  })

  it('answers 409 when the mark was closed meanwhile', async () => {
    vi.mocked(decideSitePhotoProposal).mockRejectedValue(new ConflictError('closed'))

    expect((await post({ decision: 'close' })).status).toBe(409)
  })
})
