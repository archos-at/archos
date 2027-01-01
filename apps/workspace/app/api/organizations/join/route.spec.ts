/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const seams = vi.hoisted(() => ({
  refreshSession: vi.fn(), accept: vi.fn(), land: vi.fn(), audit: vi.fn(), capture: vi.fn(),
}))
vi.mock('@workos-inc/authkit-nextjs', () => ({ refreshSession: seams.refreshSession }))
vi.mock('@/lib/onboarding/open-invitations', () => ({ acceptOpenInvitation: seams.accept }))
vi.mock('@/lib/onboarding/land-in-invited-project', () => ({ landInInvitedProject: seams.land }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: seams.audit }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: seams.capture }))

import { ConflictError } from '@/lib/api/errors'
import { POST } from './route'

const join = (body: unknown = { invitationId: 'inv_1' }) =>
  POST(new Request('http://localhost/api/organizations/join', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  seams.refreshSession.mockResolvedValue({ user: { id: 'maria', email: 'maria@office.example' } })
  seams.accept.mockResolvedValue({ organizationId: 'org_1', roleSlug: 'member' })
})

describe('POST /api/organizations/join', () => {
  it('joins as the signed-in person, opens their projects and moves the session into the office', async () => {
    const answer = await join()
    expect(await answer.json()).toEqual({ entered: true })
    expect(seams.accept).toHaveBeenCalledWith('maria', 'inv_1')
    expect(seams.land).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'maria' })
    expect(seams.refreshSession).toHaveBeenLastCalledWith({ organizationId: 'org_1', ensureSignedIn: true })
    expect(seams.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'org.invitation.accepted', organizationId: 'org_1' }))
  })

  it('says so when the office wants a sign-in of its own, though the person has joined', async () => {
    seams.refreshSession.mockResolvedValueOnce({ user: { id: 'maria', email: 'maria@office.example' } }).mockRejectedValueOnce(new Error('sso_required'))
    const answer = await join()
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ entered: false })
  })

  it('takes nothing for a person who is not signed in', async () => {
    seams.refreshSession.mockRejectedValue(new Error('no session'))
    expect((await join()).status).toBe(401)
    expect(seams.accept).not.toHaveBeenCalled()
  })

  it('takes no person or address from the request', async () => {
    expect((await join({ invitationId: 'inv_1', userId: 'clara' })).status).toBe(400)
    expect(seams.accept).not.toHaveBeenCalled()
  })

  it('moves and records nothing when the invitation is refused', async () => {
    seams.accept.mockRejectedValue(new ConflictError('closed'))
    expect((await join()).status).toBe(409)
    expect(seams.refreshSession).toHaveBeenCalledOnce()
    expect(seams.audit).not.toHaveBeenCalled()
  })

  it('reports the join without an address', async () => {
    await join()
    expect(seams.capture).toHaveBeenCalledWith({ event: 'invitation_accepted_in_app', distinctId: 'maria', organizationId: 'org_1' })
  })
})
