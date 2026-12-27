/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const workos = vi.hoisted(() => ({
  organizations: { getOrganization: vi.fn() },
  userManagement: { listOrganizationMemberships: vi.fn(), listInvitations: vi.fn() },
}))
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => workos }))
vi.mock('./repository', () => ({ findOrganization: vi.fn(), upsertOrganization: vi.fn() }))

import { getOrganizationOverview } from './service'

const pageOf = <T>(rows: T[], limit = 100) => ({
  data: rows.slice(0, limit),
  listMetadata: { after: rows.length > limit ? 'next' : null },
  autoPagination: async () => rows,
})
const invitations = (count: number, state: string) => Array.from({ length: count }, (_, index) => ({ id: `${state}-${index}`, state }))

beforeEach(() => {
  vi.clearAllMocks()
  workos.organizations.getOrganization.mockResolvedValue({ id: 'org_1', name: 'Büro Nord', domains: [], createdAt: new Date('2026-01-01') })
  workos.userManagement.listOrganizationMemberships.mockResolvedValue(pageOf([{ id: 'om_1' }, { id: 'om_2' }]))
  workos.userManagement.listInvitations.mockResolvedValue(pageOf([]))
})

describe('the office overview', () => {
  it('counts the members and every open invitation, also behind a first page of settled ones', async () => {
    workos.userManagement.listInvitations.mockResolvedValue(pageOf([...invitations(120, 'accepted'), ...invitations(3, 'pending')]))
    expect(await getOrganizationOverview('org_1')).toMatchObject({ name: 'Büro Nord', memberCount: 2, memberCountCapped: false, pendingInviteCount: 3 })
  })

  it('states no count it could not read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    workos.userManagement.listOrganizationMemberships.mockRejectedValue(new Error('timeout'))
    workos.userManagement.listInvitations.mockRejectedValue(new Error('timeout'))
    expect(await getOrganizationOverview('org_1')).toMatchObject({ name: 'Büro Nord', memberCount: null, pendingInviteCount: null })
  })
})
