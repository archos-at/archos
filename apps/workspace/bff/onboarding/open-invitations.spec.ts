/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const users = vi.hoisted(() => ({ getUser: vi.fn(), listInvitations: vi.fn(), getInvitation: vi.fn(), acceptInvitation: vi.fn() }))
const getOrganization = vi.hoisted(() => vi.fn())
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ userManagement: users, organizations: { getOrganization } }) }))

import { acceptOpenInvitation, openInvitationsOf } from './open-invitations'

const IN_A_WEEK = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000)
const invitation = (changes: object = {}) => ({
  id: 'inv_1', email: 'maria@office.example', state: 'pending', organizationId: 'org_1', roleSlug: 'member',
  acceptedUserId: null, expiresAt: IN_A_WEEK, ...changes,
})
const sent = (...data: object[]) => users.listInvitations.mockResolvedValue({ autoPagination: async () => data })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  users.getUser.mockResolvedValue({ email: 'Maria@Office.example', emailVerified: true })
  users.getInvitation.mockResolvedValue(invitation())
  getOrganization.mockImplementation(async (id: string) => ({ name: `Office ${id}` }))
  sent(invitation())
})

const NOT_TO_BE_TAKEN: [string, object][] = [
  ['somebody else’s', { email: 'clara@office.example' }],
  ['without an office', { organizationId: null }],
  ['withdrawn', { state: 'revoked' }],
  ['expired', { state: 'expired' }],
  ['past its date but still marked open', { expiresAt: YESTERDAY }],
  ['accepted by another person', { state: 'accepted', acceptedUserId: 'clara' }],
]

describe('the offices that wait for a person', () => {
  it('are named, whatever the case of the address', async () => {
    expect(await openInvitationsOf('maria')).toEqual([{ id: 'inv_1', officeName: 'Office org_1', email: 'maria@office.example' }])
    expect(users.listInvitations).toHaveBeenCalledWith({ email: 'maria@office.example' })
  })

  it.each(NOT_TO_BE_TAKEN)('leave out an invitation that is %s', async (_, changes) => {
    sent(invitation(changes))
    expect(await openInvitationsOf('maria')).toEqual([])
  })

  it('are not looked up for an address nobody has verified', async () => {
    users.getUser.mockResolvedValue({ email: 'maria@office.example', emailVerified: false })
    expect(await openInvitationsOf('maria')).toEqual([])
    expect(users.listInvitations).not.toHaveBeenCalled()
  })

  it('still show the others when one office cannot be read', async () => {
    sent(invitation({ id: 'inv_gone', organizationId: 'org_gone' }), invitation())
    getOrganization.mockRejectedValueOnce(new Error('not found'))
    expect(await openInvitationsOf('maria')).toEqual([{ id: 'inv_1', officeName: 'Office org_1', email: 'maria@office.example' }])
  })
})

describe('taking an invitation', () => {
  it('joins the office that sent it', async () => {
    expect(await acceptOpenInvitation('maria', 'inv_1')).toEqual({ organizationId: 'org_1', roleSlug: 'member' })
    expect(users.acceptInvitation).toHaveBeenCalledWith('inv_1')
  })

  it.each(NOT_TO_BE_TAKEN)('refuses one that is %s', async (_, changes) => {
    users.getInvitation.mockResolvedValue(invitation(changes))
    await expect(acceptOpenInvitation('maria', 'inv_1')).rejects.toMatchObject({ status: expect.any(Number) })
    expect(users.acceptInvitation).not.toHaveBeenCalled()
  })

  it('refuses a person whose address is not verified', async () => {
    users.getUser.mockResolvedValue({ email: 'maria@office.example', emailVerified: false })
    await expect(acceptOpenInvitation('maria', 'inv_1')).rejects.toMatchObject({ status: 404 })
    expect(users.acceptInvitation).not.toHaveBeenCalled()
  })

  it('tells an unknown invitation from a service that does not answer', async () => {
    users.getInvitation.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 404 }))
    await expect(acceptOpenInvitation('maria', 'inv_x')).rejects.toMatchObject({ status: 404 })
    users.getInvitation.mockRejectedValueOnce(new Error('timeout'))
    await expect(acceptOpenInvitation('maria', 'inv_1')).rejects.toThrow('timeout')
  })

  it('answers the office again when it was taken a moment ago', async () => {
    users.getInvitation.mockResolvedValue(invitation({ state: 'accepted', acceptedUserId: 'maria' }))
    expect(await acceptOpenInvitation('maria', 'inv_1')).toEqual({ organizationId: 'org_1', roleSlug: 'member' })
    expect(users.acceptInvitation).not.toHaveBeenCalled()
  })
})
