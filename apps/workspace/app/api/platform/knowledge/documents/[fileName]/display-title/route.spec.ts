/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/session', () => ({
  getUserSession: async () => ({ userId: 'owner-1', organizationId: 'org_platform', permissions: [] }),
}))
vi.mock('@/lib/authz/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/platform')>()),
  requirePlatformPermission: vi.fn(async () => undefined),
}))
vi.mock('@/lib/knowledge/service', () => ({ updateKnowledgeBaseDisplayTitle: vi.fn(async () => undefined) }))

import { updateKnowledgeBaseDisplayTitle } from '@/lib/knowledge/service'
import { PATCH } from './route'

const patch = (body: string) =>
  PATCH(new Request('http://localhost/x', { method: 'PATCH', body }), {
    params: Promise.resolve({ fileName: 'a.pdf' }),
  })

beforeEach(() => vi.clearAllMocks())

describe('PATCH a corpus document’s display title', () => {
  it('sets the title, and clears it only when the body says so', async () => {
    expect((await patch('{"display_title":" Brandschutz "}')).status).toBe(200)
    expect(updateKnowledgeBaseDisplayTitle).toHaveBeenLastCalledWith('a.pdf', 'Brandschutz')

    expect((await patch('{"display_title":null}')).status).toBe(200)
    expect(updateKnowledgeBaseDisplayTitle).toHaveBeenLastCalledWith('a.pdf', null)
  })

  it.each(['{"display_title":', '{"display_title":42}'])('refuses %s instead of clearing the title', async (body) => {
    expect((await patch(body)).status).toBe(400)
    expect(updateKnowledgeBaseDisplayTitle).not.toHaveBeenCalled()
  })
})
