import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const workos = vi.hoisted(() => ({
  listUsers: vi.fn(),
  listInvitations: vi.fn(),
  sendInvitation: vi.fn(),
  getInvitation: vi.fn(),
  resendInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
}))
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ userManagement: workos }) }))
const roles = vi.hoisted(() => vi.fn())
vi.mock('@/lib/authz/custom-roles', () => ({ listOrganizationRoles: roles }))
const recordAuditEvent = vi.hoisted(() => vi.fn())
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent }))
const getOrgSettings = vi.hoisted(() => vi.fn())
vi.mock('./service', () => ({ getOrgSettings }))
vi.mock('@/i18n/server', () => ({ getLocale: async () => 'de' }))

const members = vi.hoisted(() => ({ MEMBER_MANAGERS: ['project:manage'], requireMayGiveProjectRole: vi.fn() }))
vi.mock('@/lib/projects/members-service', () => members)
const projects = vi.hoisted(() => ({ listProjects: vi.fn(), projectsHolding: vi.fn() }))
vi.mock('@/lib/projects/service', () => projects)
const projectNames = vi.hoisted(() => vi.fn())
vi.mock('@/lib/projects/repository', () => ({ listProjectNamesInOrg: projectNames }))
const waiting = vi.hoisted(() => ({
  listInvitedProjects: vi.fn(),
  saveInvitedProject: vi.fn(),
  moveInvitedProjects: vi.fn(),
  deleteInvitedProjectsOf: vi.fn(),
}))
vi.mock('./invitation-projects-repository', () => waiting)

import { inviteToOrganization, listInvitations, resendInvitation, withdrawInvitation } from './invitations'
import { ForbiddenError } from '@/lib/api/errors'
import { inviteSchema } from './invitation-wire'

const session = (permissions: string[]) =>
  ({ organizationId: 'org_1', userId: 'user_1', email: 'anna@office.example', permissions }) as never
const MANAGER = session(['org:members:manage', 'org:projects:create'])
const request = new Request('https://app.example.test')
const page = <T>(data: T[]) => ({ data, autoPagination: async () => data })
const invitation = (id: string, state = 'pending') => ({
  id, email: `${id}@office.example`, state, roleSlug: 'member', organizationId: 'org_1', expiresAt: new Date('2027-01-01T00:00:00Z'),
})
const HANG = { id: '3f0c1f5e-7a3b-4f0e-9c55-0d8f6a1b2c3d', name: 'Haus am Hang' }
const AS_CONTRIBUTOR = { id: HANG.id, roleSlug: 'project-contributor' } as const
const MARIA = { email: 'maria@office.example', roleSlug: 'member' }

beforeEach(() => {
  vi.clearAllMocks()
  workos.listUsers.mockResolvedValue(page([]))
  workos.listInvitations.mockResolvedValue(page([]))
  workos.sendInvitation.mockResolvedValue(invitation('inv_1'))
  getOrgSettings.mockResolvedValue({ defaultLocale: null })
  members.requireMayGiveProjectRole.mockResolvedValue(undefined)
  projects.listProjects.mockResolvedValue([])
  projectNames.mockResolvedValue(new Map([[HANG.id, HANG.name]]))
  projects.projectsHolding.mockResolvedValue([])
  waiting.listInvitedProjects.mockResolvedValue([])
  waiting.saveInvitedProject.mockResolvedValue(undefined)
  roles.mockResolvedValue([
    { slug: 'member', name: 'Member', permissions: ['org:projects:create'] },
    { slug: 'admin', name: 'Admin', permissions: ['org:projects:create', 'org:settings:manage'] },
  ])
})

afterEach(() => vi.unstubAllEnvs())

describe('inviting a colleague to the office', () => {
  it('sends the mail in the language asked for, or else of the office, or else of the person inviting', async () => {
    await inviteToOrganization(MANAGER, MARIA, request)
    expect(workos.sendInvitation).toHaveBeenLastCalledWith({
      email: MARIA.email, organizationId: 'org_1', inviterUserId: 'user_1', roleSlug: 'member', locale: 'de',
    })
    getOrgSettings.mockResolvedValue({ defaultLocale: 'en' })
    await inviteToOrganization(MANAGER, MARIA, request)
    expect(workos.sendInvitation).toHaveBeenLastCalledWith(expect.objectContaining({ locale: 'en' }))
    await inviteToOrganization(MANAGER, { ...MARIA, locale: 'de' }, request)
    expect(workos.sendInvitation).toHaveBeenLastCalledWith(expect.objectContaining({ locale: 'de' }))
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'org.invitation.sent' }))
  })

  it.each([
    ['a role that holds more than the person inviting', { ...MARIA, roleSlug: 'admin' }, 'role-exceeds-own'],
    ['a role the office does not have', { ...MARIA, roleSlug: 'gone' }, 'unknown-role'],
  ])('refuses %s', async (_, input, reason) => {
    await expect(inviteToOrganization(MANAGER, input, request)).rejects.toMatchObject({ details: { reason } })
    expect(workos.sendInvitation).not.toHaveBeenCalled()
  })

  it('refuses the mail address of a project, also for an invitation that is sent again', async () => {
    vi.stubEnv('INBOUND_MAIL_DOMAIN', 'inbox.example.test')
    const email = 'project+haus-am-hang.abcdefghij23@Inbox.example.test'
    const refused = { status: 400, details: { reason: 'project-address' } }
    await expect(inviteToOrganization(MANAGER, { email }, request)).rejects.toMatchObject(refused)
    for (const state of ['pending', 'expired']) {
      workos.getInvitation.mockResolvedValue({ ...invitation('inv_1', state), email })
      await expect(resendInvitation(MANAGER, 'inv_1', request)).rejects.toMatchObject(refused)
    }
    expect(workos.sendInvitation).not.toHaveBeenCalled()
    expect(workos.resendInvitation).not.toHaveBeenCalled()
    await inviteToOrganization(MANAGER, { email: 'maria@example.test' }, request)
    expect(workos.sendInvitation).toHaveBeenCalledOnce()
  })

  it('refuses someone who is in the office or invited already', async () => {
    workos.listInvitations.mockResolvedValue(page([invitation('maria')]))
    await expect(inviteToOrganization(MANAGER, MARIA, request)).rejects.toMatchObject({ details: { reason: 'already-invited' } })
    workos.listUsers.mockResolvedValue(page([{ id: 'user_2' }]))
    await expect(inviteToOrganization(MANAGER, MARIA, request)).rejects.toMatchObject({ details: { reason: 'already-member' } })
    expect(workos.sendInvitation).not.toHaveBeenCalled()
  })

  it('is closed to a person who does not manage members', async () => {
    const member = session(['org:projects:create'])
    await expect(listInvitations(member)).rejects.toMatchObject({ status: 403 })
    await expect(inviteToOrganization(member, MARIA, request)).rejects.toMatchObject({ status: 403 })
  })

  it('lists only open invitations, and only roles the reader may give', async () => {
    workos.listInvitations.mockResolvedValue(page([invitation('open'), invitation('done', 'accepted')]))
    const listed = await listInvitations(MANAGER)
    expect(listed.invitations.map(({ id }) => id)).toEqual(['open'])
    expect(listed.roles.map(({ slug }) => slug)).toEqual(['member'])
  })

  it('names only the projects the reader may see, and offers those they may add people to', async () => {
    workos.listInvitations.mockResolvedValue(page([invitation('open')]))
    projects.listProjects.mockResolvedValue([HANG, { id: 'p_read', name: 'Read only' }])
    projects.projectsHolding.mockResolvedValue([HANG])
    waiting.listInvitedProjects.mockResolvedValue([
      { invitationId: 'open', projectId: HANG.id, roleSlug: 'project-editor' },
      { invitationId: 'open', projectId: 'p_hidden', roleSlug: 'project-editor' },
      { invitationId: 'another', projectId: HANG.id, roleSlug: 'project-editor' },
    ])
    const listed = await listInvitations(MANAGER)
    expect(listed.invitations[0]!.projects).toEqual([{ ...HANG, roleSlug: 'project-editor' }])
    expect(listed.projects).toEqual([HANG])
  })

  it('takes an address with spaces and capitals', () => {
    expect(inviteSchema.parse({ email: ' Maria@Office.example ' })).toEqual({ email: 'maria@office.example' })
  })
})

describe('inviting a colleague to a project', () => {
  const row = { organizationId: 'org_1', projectId: HANG.id, roleSlug: 'project-contributor', invitedBy: 'user_1' }

  it('keeps the project with the invitation it sent', async () => {
    const sent = await inviteToOrganization(MANAGER, { ...MARIA, project: AS_CONTRIBUTOR }, request)
    expect(waiting.saveInvitedProject).toHaveBeenCalledWith({ ...row, invitationId: 'inv_1' })
    expect(sent.projects).toEqual([{ ...HANG, roleSlug: 'project-contributor' }])
  })

  it('adds the project to an invitation that is already open, without a second mail', async () => {
    workos.listInvitations.mockResolvedValue(page([invitation('maria')]))
    await inviteToOrganization(MANAGER, { ...MARIA, project: AS_CONTRIBUTOR }, request)
    expect(waiting.saveInvitedProject).toHaveBeenCalledWith({ ...row, invitationId: 'maria' })
    expect(workos.sendInvitation).not.toHaveBeenCalled()
  })

  it('sends nothing when the project role is not theirs to give', async () => {
    members.requireMayGiveProjectRole.mockRejectedValue(new ForbiddenError())
    await expect(inviteToOrganization(MANAGER, { ...MARIA, project: AS_CONTRIBUTOR }, request)).rejects.toMatchObject({ status: 403 })
    expect(workos.sendInvitation).not.toHaveBeenCalled()
  })

  it('leaves an open invitation as it is when it carries another role in the office', async () => {
    roles.mockResolvedValue([{ slug: 'member', name: 'Member', permissions: [] }, { slug: 'org-billing-admin', name: 'Budgets', permissions: [] }])
    workos.listInvitations.mockResolvedValue(page([invitation('maria')]))
    const asBudgets = { email: MARIA.email, roleSlug: 'org-billing-admin', project: AS_CONTRIBUTOR }
    await expect(inviteToOrganization(MANAGER, asBudgets, request)).rejects.toMatchObject({ details: { reason: 'invited-with-another-role' } })
    expect(waiting.saveInvitedProject).not.toHaveBeenCalled()
    expect((await inviteToOrganization(MANAGER, { email: MARIA.email, project: AS_CONTRIBUTOR }, request)).projects).toHaveLength(1)
  })

  it('keeps nothing when the project cannot be named', async () => {
    projectNames.mockRejectedValue(new Error('database down'))
    workos.listInvitations.mockResolvedValue(page([invitation('maria')]))
    await expect(inviteToOrganization(MANAGER, { ...MARIA, project: AS_CONTRIBUTOR }, request)).rejects.toThrow('database down')
    expect(waiting.saveInvitedProject).not.toHaveBeenCalled()
  })

  it('answers without the project when the mail went out but the project could not be kept', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    waiting.saveInvitedProject.mockRejectedValue(new Error('database down'))
    expect((await inviteToOrganization(MANAGER, { ...MARIA, project: AS_CONTRIBUTOR }, request)).projects).toEqual([])
  })
})

const DAY = 24 * 60 * 60 * 1000
const expiredFor = (days: number, id = 'late', email = 'late@office.example') => ({
  ...invitation(id, 'expired'), email, expiresAt: new Date(Date.now() - days * DAY),
})

describe('an invitation that ran out', () => {
  it('stays listed for a month, once per address, until the person joined or was invited again', async () => {
    workos.listInvitations.mockResolvedValue(page([
      expiredFor(2), expiredFor(9, 'later'), expiredFor(40, 'gone', 'gone@office.example'),
      expiredFor(2, 'x1', 'maria@office.example'), invitation('maria'),
      expiredFor(2, 'x2', 'done@office.example'), invitation('done', 'accepted'),
    ]))
    const { invitations } = await listInvitations(MANAGER)
    expect(invitations.map(({ id, expired }) => [id, expired])).toEqual([['maria', false], ['late', true]])
  })

  it('is replaced by a new one that keeps its role and its projects', async () => {
    workos.getInvitation.mockResolvedValue(expiredFor(2))
    workos.sendInvitation.mockResolvedValue(invitation('new'))
    expect(await resendInvitation(MANAGER, 'late', request)).toEqual({ id: 'new' })
    expect(workos.sendInvitation).toHaveBeenCalledWith(expect.objectContaining({ email: 'late@office.example', roleSlug: 'member' }))
    expect(waiting.moveInvitedProjects).toHaveBeenCalledWith('org_1', 'late', 'new')
    expect(workos.resendInvitation).not.toHaveBeenCalled()
  })

  it('is not replaced with a role beyond the person sending it, nor beside an open one', async () => {
    workos.getInvitation.mockResolvedValue({ ...expiredFor(2), roleSlug: 'admin' })
    await expect(resendInvitation(MANAGER, 'late', request)).rejects.toMatchObject({ details: { reason: 'role-exceeds-own' } })
    workos.getInvitation.mockResolvedValue(expiredFor(2))
    workos.listInvitations.mockResolvedValue(page([invitation('late')]))
    await expect(resendInvitation(MANAGER, 'late', request)).rejects.toMatchObject({ details: { reason: 'already-invited' } })
    expect(workos.sendInvitation).not.toHaveBeenCalled()
  })
})

describe('an open invitation', () => {
  it('goes out once more', async () => {
    workos.getInvitation.mockResolvedValue(invitation('maria'))
    expect(await resendInvitation(MANAGER, 'maria', request)).toEqual({ id: 'maria' })
    expect(workos.resendInvitation).toHaveBeenCalledWith('maria', { locale: 'de' })
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'org.invitation.resent' }))
  })

  it('is withdrawn together with the projects it would have opened', async () => {
    workos.getInvitation.mockResolvedValue(invitation('maria'))
    await withdrawInvitation(MANAGER, 'maria', request)
    expect(workos.revokeInvitation).toHaveBeenCalledWith('maria')
    expect(waiting.deleteInvitedProjectsOf).toHaveBeenCalledWith('org_1', 'maria')
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'org.invitation.withdrawn' }))
  })

  it.each([
    ['belongs to another office', { ...invitation('maria'), organizationId: 'org_2' }, 404],
    ['was accepted', invitation('maria', 'accepted'), 409],
  ])('is left alone when it %s', async (_, found, status) => {
    workos.getInvitation.mockResolvedValue(found)
    await expect(resendInvitation(MANAGER, 'maria', request)).rejects.toMatchObject({ status })
    await expect(withdrawInvitation(MANAGER, 'maria', request)).rejects.toMatchObject({ status })
    expect(workos.resendInvitation).not.toHaveBeenCalled()
    expect(workos.revokeInvitation).not.toHaveBeenCalled()
  })

  it('is not found when WorkOS does not know it, and changed by nobody but who manages members', async () => {
    workos.getInvitation.mockRejectedValue(Object.assign(new Error('no'), { status: 404 }))
    await expect(withdrawInvitation(MANAGER, 'none', request)).rejects.toMatchObject({ status: 404 })
    const member = session(['org:projects:create'])
    await expect(withdrawInvitation(member, 'maria', request)).rejects.toMatchObject({ status: 403 })
    await expect(resendInvitation(member, 'maria', request)).rejects.toMatchObject({ status: 403 })
  })
})
