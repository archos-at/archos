/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Project } from '@/lib/db/schema/projects'

vi.mock('@/lib/projects/repository', () => ({ listProjectsInOrg: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ projectsHolding: vi.fn() }))
vi.mock('@/lib/documents/personal-shelf-door', () => ({ mayReachPersonalShelf: vi.fn(() => true) }))

import { mayReachPersonalShelf } from '@/lib/documents/personal-shelf-door'
import { listProjectsInOrg } from '@/lib/projects/repository'
import { projectsHolding } from '@/lib/projects/service'
import { listCopyTargets } from './targets'

const session = (permissions: string[]): AuthorizedSession => ({
  userId: 'user_1',
  email: 'lena@example.test',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions,
  name: null,
  accessToken: '',
  featureFlags: null,
})

const project = (id: string, name: string) => ({ id, name, status: 'active' }) as Project

describe('listCopyTargets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listProjectsInOrg).mockResolvedValue([project('p1', 'Schule'), project('p2', 'Kita')])
    vi.mocked(projectsHolding).mockImplementation(async (_session, projects) => projects.filter((entry) => entry.id === 'p1'))
  })

  it('lists the projects the reader may write, the office shelf for pages alone without its permission, and their own shelf', async () => {
    const plain = await listCopyTargets(session([]))
    expect(listProjectsInOrg).toHaveBeenCalledWith('org_1', { order: 'newest' })
    expect(projectsHolding).toHaveBeenCalledWith(expect.anything(), expect.any(Array), ['project:documents:write', 'project:edit'])
    expect(plain.targets).toEqual([{ scope: 'project', projectId: 'p1', name: 'Schule' }, { scope: 'office_shelf', takes: 'pages' }, { scope: 'personal' }])

    const manager = await listCopyTargets(session(['org:office_shelf:manage']))
    expect(manager.targets).toContainEqual({ scope: 'office_shelf', takes: 'everything' })
  })

  it('leaves out the own shelf where the door does not reach it', async () => {
    vi.mocked(mayReachPersonalShelf).mockReturnValue(false)
    expect((await listCopyTargets(session([]))).targets).not.toContainEqual({ scope: 'personal' })
  })
})
