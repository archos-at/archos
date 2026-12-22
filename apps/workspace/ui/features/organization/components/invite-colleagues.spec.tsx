import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { ApiRequestError } from '@/adapters/api/api-error'
import { render, screen } from '@/test-utils'

const client = vi.hoisted(() => ({ listInvitations: vi.fn(), sendInvitation: vi.fn() }))
vi.mock('@/adapters/api/invitations-client', () => client)

import { InviteColleagues } from './invite-colleagues'

const OPEN = { id: 'inv_1', email: 'maria@office.example', roleSlug: 'member', expiresAt: '2027-01-01T00:00:00.000Z' }

beforeEach(() => {
  vi.clearAllMocks()
  client.listInvitations.mockResolvedValue({ invitations: [], roles: [{ slug: 'member', name: 'Member' }] })
  client.sendInvitation.mockResolvedValue(OPEN)
})

describe('inviting colleagues to the office', () => {
  test('sends the invitation in the language on screen, then lists it as open', async () => {
    const user = userEvent.setup()
    render(<InviteColleagues />)
    client.listInvitations.mockResolvedValue({ invitations: [OPEN], roles: [{ slug: 'member', name: 'Member' }] })
    await user.type(screen.getByLabelText('Email address'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(client.sendInvitation).toHaveBeenCalledWith({ email: OPEN.email, roleSlug: 'member', locale: 'en' })
    expect(await screen.findByTestId('open-invitation')).toHaveTextContent('Member · valid until')
  })

  test('says why an invitation was refused', async () => {
    client.sendInvitation.mockRejectedValue(new ApiRequestError('no', 409, 'already-member'))
    const user = userEvent.setup()
    render(<InviteColleagues />)
    await user.type(screen.getByLabelText('Email address'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(await screen.findByText('This person is already in your office.')).toBeInTheDocument()
  })
})
