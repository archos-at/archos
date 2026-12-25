/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { storedPagePicture, refuse } = vi.hoisted(() => ({ storedPagePicture: vi.fn(), refuse: vi.fn() }))
vi.mock('@/lib/documents/page-picture', () => ({ storedPagePicture }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent: refuse }))
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn(async () => ({ userId: 'user_1', organizationId: 'org_1', role: 'member', permissions: [] })),
}))

import { ForbiddenError } from '@/lib/api/errors'
import { GET } from './route'

const get = (page: string, query = '') =>
  GET(new Request(`https://app.example.test/api/documents/d-1/pages/${page}/picture${query}`) as never, { params: Promise.resolve({ id: 'd-1', page }) } as never)

beforeEach(() => {
  storedPagePicture.mockReset().mockImplementation(async () => new Response('jpeg'))
  refuse.mockReset().mockResolvedValue(undefined)
})

describe('GET a page’s picture', () => {
  it('draws the page asked for, as large as asked for', async () => {
    expect((await get('3', '?longSide=4000')).status).toBe(200)
    expect(storedPagePicture).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }), 'd-1', 3, 4000)
  })

  it.each([['0'], ['x'], ['1.5']])('refuses page %s as the caller’s mistake', async (page) => {
    expect((await get(page)).status).toBe(400)
    expect(storedPagePicture).not.toHaveBeenCalled()
  })

  it('refuses a picture larger than the file service draws', async () => {
    expect((await get('1', '?longSide=9000')).status).toBe(400)
  })

  it('draws nothing of a licensed copy for an agent', async () => {
    refuse.mockRejectedValueOnce(new ForbiddenError('Licensed copy'))
    expect((await get('1')).status).toBe(403)
    expect(storedPagePicture).not.toHaveBeenCalled()
  })
})
