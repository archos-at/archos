/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const seams = vi.hoisted(() => ({ listProjects: vi.fn(), organizationHasProject: vi.fn(), activeMembersHolding: vi.fn(), resolvePeople: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ listProjects: seams.listProjects }))
vi.mock('@/lib/projects/repository', () => ({ organizationHasProject: seams.organizationHasProject }))
vi.mock('@/lib/organizations/members-holding', () => ({ activeMembersHolding: seams.activeMembersHolding }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: seams.resolvePeople }))

const joinInvitedProjects = vi.hoisted(() => vi.fn())
vi.mock('./invited-projects', () => ({ joinInvitedProjects }))

import { firstStepsFor } from './first-steps'

const bert = { organizationId: 'org_1', userId: 'bert', permissions: ['org:projects:create'] } as never

describe('what a person without a project is told', () => {
  beforeEach(() => {
    joinInvitedProjects.mockResolvedValue([])
    seams.listProjects.mockResolvedValue([])
    seams.organizationHasProject.mockResolvedValue(true)
    seams.activeMembersHolding.mockResolvedValue(['anna'])
    seams.resolvePeople.mockResolvedValue(new Map([['anna', { name: 'Anna Erste' }]]))
  })

  it('names who can add them when the office has projects, and nothing of the projects', async () => {
    expect(await firstStepsFor(bert)).toEqual({ canCreate: true, canInvite: false, addedBy: ['Anna Erste'] })
    expect(seams.activeMembersHolding).toHaveBeenCalledWith('org_1', 'org:projects:administer')
  })

  it('leaves the first person of an empty office to the first project', async () => {
    seams.organizationHasProject.mockResolvedValue(false)
    expect(await firstStepsFor(bert)).toMatchObject({ addedBy: null })
  })

  it('still says that the office has projects when the names cannot be read', async () => {
    seams.activeMembersHolding.mockRejectedValue(new Error('workos down'))
    expect(await firstStepsFor(bert)).toMatchObject({ addedBy: [] })
  })

  it('says nothing to someone whose invitation opens a project just now', async () => {
    joinInvitedProjects.mockResolvedValue(['p1'])
    expect(await firstStepsFor(bert)).toBeNull()
  })

  it('says nothing to someone who sees a project', async () => {
    seams.listProjects.mockResolvedValue([{ id: 'p1' }])
    expect(await firstStepsFor(bert)).toBeNull()
  })
})
