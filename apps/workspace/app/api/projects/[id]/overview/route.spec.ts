/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'admin',
    permissions: [],
  }),
}))

vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn().mockResolvedValue({ role: 'project-admin' }),
}))

vi.mock('@/lib/db', () => ({
  getDb: vi.fn(),
}))

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())

import { asDb } from '@/test-utils/db-fixtures'
import { NotFoundError } from '@/lib/api/errors'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { GET } from './route'

describe('GET /api/projects/[id]/overview', () => {
  it("narrows the count, size and recent list to a member's own quarantined files", async () => {
    const { getDb } = await import('@/lib/db')
    const member = {
      userId: 'member-1',
      organizationId: 'org-1',
      email: 'member@grid.com',
      role: 'member',
      permissions: [],
    } as unknown as AuthorizedSession
    vi.mocked(requireAuthorizedSession).mockResolvedValueOnce(member)
    vi.mocked(requireProjectAccess).mockImplementation(async (_session, _projectId, permission) => {
      if (permission === 'project:manage') throw new NotFoundError('Project not found')
      return { role: 'project-viewer' } as Awaited<ReturnType<typeof requireProjectAccess>>
    })

    const predicates: SQL[] = []
    const projectRow = { id: 'proj-1', name: 'P', collectionName: 'c', createdAt: new Date(), profile: null, profileDisplay: null }
    const mockLimit = vi.fn().mockResolvedValueOnce([projectRow]).mockResolvedValueOnce([])
    const mockWhere = vi.fn().mockImplementation((predicate: SQL) => {
      predicates.push(predicate)
      return Object.assign(Promise.resolve([{ count: 0, totalSize: 0 }]), {
        orderBy: () => ({ limit: mockLimit }),
        limit: mockLimit,
      })
    })
    vi.mocked(getDb).mockReturnValue(
      asDb({ select: vi.fn().mockImplementation(() => ({ from: () => ({ where: mockWhere }) })) })
    )

    const response = await GET(new Request('https://grid.test/api/projects/proj-1/overview'), {
      params: Promise.resolve({ id: 'proj-1' }),
    })
    expect(response.status).toBe(200)

    expect(predicates).toHaveLength(3)
    for (const predicate of predicates.slice(1)) {
      const { params } = new PgDialect().sqlToQuery(predicate)
      expect(params).toEqual(expect.arrayContaining(['quarantined', 'member-1']))
    }
  })
})
