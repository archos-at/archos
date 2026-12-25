/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const effective = vi.fn()
vi.mock('@/lib/workos/client', () => ({
  getWorkOS: () => ({ authorization: { listEffectivePermissionsByExternalId: effective } }),
}))
const page = (views: boolean) => ({ autoPagination: async () => (views ? [{ slug: 'project:view' }] : []) })

const listProjectsInOrg = vi.fn()
vi.mock('@/lib/projects/deletion-repository', () => ({ restoreProjectIfPending: vi.fn(), softDeleteProjectAndEnqueue: vi.fn() }))
vi.mock('./repository', () => ({
  listProjectsInOrg: (...args: unknown[]) => listProjectsInOrg(...args),
  findProjectInOrg: vi.fn(),
  insertProject: vi.fn(),
  renameProjectInOrg: vi.fn(),
  setProjectWorkosResourceId: vi.fn(),
}))

const countDocumentsByProject = vi.fn()
const waitingMailCounts = vi.hoisted(() => vi.fn(async (_session: unknown, ids: readonly string[]) => (ids.includes('proj_beta') ? { proj_beta: 2 } : {})))
vi.mock('@/lib/inbound-mail/waiting-counts', () => ({ waitingMailCounts }))
vi.mock('@/lib/documents/repository', () => ({
  countDocumentsByProject: (...args: unknown[]) => countDocumentsByProject(...args),
}))

const getHiddenFolderIds = vi.fn()
vi.mock('@/lib/authz/folder-access', async () => ({
  ...(await vi.importActual<typeof import('@/lib/authz/folder-access-rule')>('@/lib/authz/folder-access-rule')),
  getHiddenFolderIds: (...args: unknown[]) => getHiddenFolderIds(...args),
  clearanceOf: vi.fn(),
  customFolderNames: vi.fn(),
  readableFolderIdsFor: vi.fn(),
}))

const lastProjectActivityByUser = vi.fn()
vi.mock('@/lib/conversations/repository', () => ({
  lastProjectActivityByUser: (...args: unknown[]) => lastProjectActivityByUser(...args),
  listConversationIdsForProject: vi.fn(),
}))

import { listProjects, projectsHolding } from './service'
import { makeProject } from '@/test-utils/db-fixtures'
import type { AuthorizedSession } from '@/lib/auth/types'

const session = (overrides: Partial<AuthorizedSession> = {}): AuthorizedSession => ({
  userId: 'user_1',
  email: 'someone@example.test',
  name: 'Someone',
  accessToken: 'token',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
  ...overrides,
})

const ALPHA = makeProject({ id: 'proj_alpha', name: 'Alpha', organizationId: 'org_1' })
const BETA = makeProject({ id: 'proj_beta', name: 'Beta', organizationId: 'org_1' })
const GAMMA = makeProject({ id: 'proj_gamma', name: 'Gamma', organizationId: 'org_1' })

describe('listProjects', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listProjectsInOrg.mockResolvedValue([ALPHA, BETA, GAMMA])
    vi.stubEnv('AUTHZ_CACHE_TTL_MS', '0')
  })

  it('returns ONLY the projects the member holds project:view on', async () => {
    effective.mockImplementation(({ externalId }: { externalId: string }) =>
      Promise.resolve(page(externalId === 'proj_beta'))
    )

    const visible = await listProjects(session())

    expect(visible.map((project) => project.id)).toEqual(['proj_beta'])
  })

  it('lists a closed project for every member, without asking for a grant (ADR-0090)', async () => {
    const closed = makeProject({ id: 'proj_closed', name: 'Closed', status: 'closed', closedAt: new Date(), closedBy: 'u' })
    listProjectsInOrg.mockResolvedValue([ALPHA, closed])
    effective.mockResolvedValue(page(false))

    const visible = await listProjects(session())

    expect(visible.map((project) => project.id)).toEqual(['proj_closed'])
    expect(effective).toHaveBeenCalledTimes(1)
  })

  it('asks WorkOS once per project, for the caller membership', async () => {
    effective.mockResolvedValue(page(true))

    await listProjects(session())

    expect(effective).toHaveBeenCalledTimes(3)
    expect(effective).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationMembershipId: 'om_1',
        externalId: 'proj_alpha',
        resourceTypeSlug: 'project',
      })
    )
  })

  it('the bypass is the PERMISSION, not the role slug', async () => {
    const custom = await listProjects(
      session({ role: 'acme-owner', permissions: ['org:projects:administer'] })
    )
    expect(custom).toHaveLength(3)
    expect(effective).not.toHaveBeenCalled()

    effective.mockResolvedValue(page(false))
    const auditor = await listProjects(
      session({ role: 'org-auditor', permissions: ['org:audit:view'] })
    )
    expect(auditor).toHaveLength(0)
    expect(effective).toHaveBeenCalled()
  })

  it('offers no closed project for writing, not even to who administers every project', async () => {
    const closed = makeProject({ id: 'proj_closed', name: 'Closed', status: 'closed', closedAt: new Date(), closedBy: 'u' })
    const administrator = session({ permissions: ['org:projects:administer'] })

    expect(await projectsHolding(administrator, [ALPHA, closed], ['project:documents:write', 'project:edit'])).toEqual([ALPHA])
    expect(await projectsHolding(administrator, [ALPHA, closed])).toEqual([ALPHA, closed])
  })

  it('fails closed per project: one broken lookup hides that project, not the page', async () => {
    effective.mockImplementation(({ externalId }: { externalId: string }) =>
      externalId === 'proj_beta'
        ? Promise.reject(new Error('workos unreachable'))
        : Promise.resolve(page(true))
    )

    const visible = await listProjects(session())

    expect(visible.map((project) => project.id)).toEqual(['proj_alpha', 'proj_gamma'])
  })

  it('never reaches outside the caller organization', async () => {
    effective.mockResolvedValue(page(true))

    await listProjects(session({ organizationId: 'org_1' }))

    expect(listProjectsInOrg).toHaveBeenCalledWith('org_1', { order: 'newest' })
  })
})
