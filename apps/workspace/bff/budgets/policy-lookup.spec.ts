/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'

vi.mock('@/lib/llm-credentials/service', () => ({ isOrgOnOwnKey: async () => true }))
vi.mock('@/lib/pricing/service', () => ({ getEffectivePricing: vi.fn() }))
vi.mock('./repository', () => ({ findActivePolicy: async () => null, listActivePolicies: vi.fn(async () => []) }))
vi.mock('@/lib/projects/repository', () => ({ listProjectsInOrg: vi.fn() }))

import { listProjectsInOrg } from '@/lib/projects/repository'
import { getBudgetOverview } from './policy-lookup'

const reader = (permissions: string[]) =>
  ({ organizationId: 'org_1', userId: 'user_1', role: 'member', permissions }) as unknown as AuthorizedSession

beforeEach(() => {
  vi.mocked(listProjectsInOrg)
    .mockReset()
    .mockResolvedValue([{ id: 'p1', name: 'Wohnbau Graz', collectionName: 'proj_1' }] as never)
})

describe('getBudgetOverview', () => {
  it('names a budget manager every project of the office a limit can stand on, and nothing else of it', async () => {
    const overview = await getBudgetOverview(reader([ORG_PERMISSIONS.budgetsManage]))

    expect(overview.projects).toEqual([{ id: 'p1', name: 'Wohnbau Graz' }])
    expect(overview.policies).toEqual([])
    expect(listProjectsInOrg).toHaveBeenCalledWith('org_1')
  })

  it('answers anyone else with their own limits alone', async () => {
    const overview = await getBudgetOverview(reader([]))

    expect(overview).not.toHaveProperty('projects')
    expect(overview).not.toHaveProperty('policies')
    expect(listProjectsInOrg).not.toHaveBeenCalled()
  })
})
