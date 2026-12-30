/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const seams = vi.hoisted(() => ({
  listInvitations: vi.fn(),
  inviter: vi.fn(),
  membership: vi.fn(),
  opensAlready: vi.fn(),
  setProjectMemberRole: vi.fn(),
  listInvitedProjects: vi.fn(),
  deleteInvitedProject: vi.fn(),
}))
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ userManagement: { listInvitations: seams.listInvitations } }) }))
vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: seams.inviter }))
vi.mock('@/lib/authz/project-membership', () => ({
  lookupSubjectMembership: seams.membership,
  roleOpensProjectStrict: seams.opensAlready,
}))
vi.mock('@/lib/projects/members-service', () => ({ setProjectMemberRole: seams.setProjectMemberRole }))
vi.mock('@/lib/organizations/invitation-projects-repository', () => ({
  listInvitedProjects: seams.listInvitedProjects,
  deleteInvitedProject: seams.deleteInvitedProject,
}))

import { ForbiddenError, ServiceUnavailableError } from '@/lib/api/errors'
import { joinInvitedProjects } from './invited-projects'

const MARIA = { organizationId: 'org_1', userId: 'maria' }
const ANNA = { userId: 'anna' }
const row = (projectId: string, invitationId = 'inv_1') => ({ ...MARIA, invitationId, projectId, roleSlug: 'project-contributor', invitedBy: 'anna' })
const invitations = (...data: object[]) => seams.listInvitations.mockResolvedValue({ autoPagination: async () => data })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  invitations({ id: 'inv_1', state: 'accepted', acceptedUserId: 'maria' })
  seams.listInvitedProjects.mockResolvedValue([row('p1')])
  seams.inviter.mockResolvedValue(ANNA)
  seams.membership.mockResolvedValue({ organizationMembershipId: 'om_maria' })
  seams.opensAlready.mockResolvedValue(false)
})

describe('a person who joined by an invitation', () => {
  it('gets the role in each project, given as the person who invited them, once', async () => {
    seams.listInvitedProjects.mockResolvedValue([row('p1'), row('p2')])
    expect(await joinInvitedProjects(MARIA)).toEqual(['p1', 'p2'])
    expect(seams.setProjectMemberRole).toHaveBeenCalledWith(ANNA, 'p1', {
      organizationMembershipId: 'om_maria', roleSlug: 'project-contributor',
    })
    expect(seams.deleteInvitedProject).toHaveBeenCalledTimes(2)
  })

  it('keeps a role somebody gave them in the meantime', async () => {
    seams.opensAlready.mockResolvedValue(true)
    expect(await joinInvitedProjects(MARIA)).toEqual(['p1'])
    expect(seams.setProjectMemberRole).not.toHaveBeenCalled()
    expect(seams.deleteInvitedProject).toHaveBeenCalledOnce()
  })

  it('starts in the project although the served invitation could not be forgotten', async () => {
    seams.listInvitedProjects.mockResolvedValue([row('p1'), row('p2')])
    seams.deleteInvitedProject.mockRejectedValueOnce(new Error('database down'))
    expect(await joinInvitedProjects(MARIA)).toEqual(['p1', 'p2'])
  })

  it.each([
    ['has left the office', () => seams.inviter.mockResolvedValue(null)],
    ['may no longer give the role', () => seams.setProjectMemberRole.mockRejectedValue(new ForbiddenError())],
  ])('gets nothing when the person who invited them %s', async (_, arrange) => {
    arrange()
    expect(await joinInvitedProjects(MARIA)).toEqual([])
    expect(seams.deleteInvitedProject).toHaveBeenCalledOnce()
  })

  it.each([
    ['access cannot be read', () => seams.setProjectMemberRole.mockRejectedValue(new ServiceUnavailableError('later'))],
    ['WorkOS does not answer', () => seams.opensAlready.mockRejectedValue(new Error('timeout'))],
    ['their membership is not there yet', () => seams.membership.mockResolvedValue(null)],
  ])('is served the next time when %s', async (_, arrange) => {
    arrange()
    expect(await joinInvitedProjects(MARIA)).toEqual([])
    expect(seams.deleteInvitedProject).not.toHaveBeenCalled()
  })
})

describe('somebody else’s invitation', () => {
  it.each([
    ['open', { id: 'inv_1', state: 'pending', acceptedUserId: null }],
    ['accepted by another person', { id: 'inv_1', state: 'accepted', acceptedUserId: 'clara' }],
  ])('stays as it is when %s', async (_, invitation) => {
    invitations(invitation)
    expect(await joinInvitedProjects(MARIA)).toEqual([])
    expect(seams.setProjectMemberRole).not.toHaveBeenCalled()
    expect(seams.deleteInvitedProject).not.toHaveBeenCalled()
  })

  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

  it('keeps its projects while it has only just expired and can be sent again', async () => {
    invitations({ id: 'inv_1', state: 'expired', acceptedUserId: null, expiresAt: daysAgo(3) })
    expect(await joinInvitedProjects(MARIA)).toEqual([])
    expect(seams.deleteInvitedProject).not.toHaveBeenCalled()
  })

  it.each(['revoked', 'expired'])('is forgotten once %s, and opens nothing', async (state) => {
    invitations({ id: 'inv_1', state, acceptedUserId: null, expiresAt: daysAgo(31) })
    expect(await joinInvitedProjects(MARIA)).toEqual([])
    expect(seams.setProjectMemberRole).not.toHaveBeenCalled()
    expect(seams.deleteInvitedProject).toHaveBeenCalledOnce()
  })

  it('costs no call to WorkOS while no invitation of the office carries a project', async () => {
    seams.listInvitedProjects.mockResolvedValue([])
    await joinInvitedProjects(MARIA)
    expect(seams.listInvitations).not.toHaveBeenCalled()
  })
})
