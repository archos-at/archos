/**
 * @vitest-environment node
 */
import type { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import { readCitedSources } from '@/lib/pages/cited-sources'
import { GET } from './route'

const session = { userId: 'user-1', organizationId: 'org-1', email: 'anna@example.test', role: 'member' }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/pages/cited-sources', () => ({ readCitedSources: vi.fn() }))

const read = (id: string) => GET(new Request(`https://grid.test/api/documents/${id}/page/sources`) as unknown as NextRequest, { params: Promise.resolve({ id }) })

describe('GET /api/documents/[id]/page/sources', () => {
  it('answers the sources as the one who asks may see them', async () => {
    vi.mocked(readCitedSources).mockResolvedValue({ contentHash: 'h', sources: [] })
    const response = await read('doc-1')
    expect(await response.json()).toEqual({ contentHash: 'h', sources: [] })
    expect(readCitedSources).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', organizationId: 'org-1' }), 'doc-1')
  })

  it('knows no page the one who asks may not open', async () => {
    vi.mocked(readCitedSources).mockRejectedValue(new NotFoundError('Document not found'))
    expect((await read('doc-2')).status).toBe(404)
  })
})
