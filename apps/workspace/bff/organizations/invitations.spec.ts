import { beforeEach, describe, expect, it, vi } from 'vitest'

const workos = vi.hoisted(() => ({
  listUsers: vi.fn(),
  listInvitations: vi.fn(),
  sendInvitation: vi.fn(),
}))
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ userManagement: workos }) }))
const roles = vi.hoisted(() => vi.fn())
vi.mock('@/lib/authz/custom-roles', () => ({ listOrganizationRoles: roles }))
const recordAuditEvent = vi.hoisted(() => vi.fn())
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent }))
const getOrgSettings = vi.hoisted(() => vi.fn())
vi.mock('./service', () => ({ getOrgSettings }))
vi.mock('@/i18n/server', () => ({ getLocale: async () => 'de' }))

import { inviteToOrganization, listInvitations } from './invitations'
import { inviteSchema } from './invitation-wire'

const session = (permissions: string[]) =>
  ({ organizationId: 'org_1', userId: 'user_1', email: 'anna@office.example', permissions }) as never
const MANAGER = session(['org:members:manage', 'org:projects:create'])
const request = new Request('https://app.example.test')
const page = <T>(data: T[]) => ({ data, autoPagination: async () => data })
const invitation = (id: string, state = 'pending') => ({
  id, email: `${id}@office.example`, state, roleSlug: 'member', expiresAt: new Date('2027-01-01T00:00:00Z'),
})
const MARIA = { email: 'maria@office.example', roleSlug: 'member' }

beforeEach(() => {
  vi.clearAllMocks()
  workos.listUsers.mockResolvedValue(page([]))
  workos.listInvitations.mockResolvedValue(page([]))
  workos.sendInvitation.mockResolvedValue(invitation('inv_1'))
  getOrgSettings.mockResolvedValue({ defaultLocale: null })
  roles.mockResolvedValue([
    { slug: 'member', name: 'Member', permissions: ['org:projects:create'] },
    { slug: 'admin', name: 'Admin', permissions: ['org:projects:create', 'org:settings:manage'] },
  ])
})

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

  it('takes an address with spaces and capitals, and a member unless told otherwise', () => {
    expect(inviteSchema.parse({ email: ' Maria@Office.example ' })).toEqual({ email: 'maria@office.example', roleSlug: 'member' })
  })
})
