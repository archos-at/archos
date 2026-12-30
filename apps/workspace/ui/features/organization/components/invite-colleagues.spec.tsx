import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { ApiRequestError } from '@/adapters/api/api-error'
import { render, screen } from '@/test-utils'

const client = vi.hoisted(() => ({ listInvitations: vi.fn(), sendInvitation: vi.fn() }))
vi.mock('@/adapters/api/invitations-client', () => client)

import { InviteColleagues } from './invite-colleagues'

const OPEN = { id: 'inv_1', email: 'maria@office.example', roleSlug: 'member', expiresAt: '2027-01-01T00:00:00.000Z', projects: [] as object[] }
const HANG = { id: 'p1', name: 'Haus am Hang' }

beforeEach(() => {
  vi.clearAllMocks()
  client.listInvitations.mockResolvedValue({ invitations: [], roles: [{ slug: 'member', name: 'Member' }], projects: [] })
  client.sendInvitation.mockResolvedValue(OPEN)
})

describe('inviting colleagues to the office', () => {
  test('sends the invitation, then lists it as open', async () => {
    const user = userEvent.setup()
    render(<InviteColleagues />)
    client.listInvitations.mockResolvedValue({ invitations: [OPEN], roles: [{ slug: 'member', name: 'Member' }], projects: [] })
    await user.type(screen.getByLabelText('Email address'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(client.sendInvitation).toHaveBeenCalledWith({ email: OPEN.email, roleSlug: 'member' })
    expect(await screen.findByTestId('open-invitation')).toHaveTextContent('Member · valid until')
  })

  test('opens a project to them, with a role that can ask', async () => {
    const opened = { ...OPEN, projects: [{ ...HANG, roleSlug: 'project-contributor' }] }
    client.listInvitations.mockResolvedValue({ invitations: [opened], roles: [{ slug: 'member', name: 'Member' }], projects: [HANG] })
    client.sendInvitation.mockResolvedValue(opened)
    const user = userEvent.setup()
    render(<InviteColleagues />)
    await user.click(await screen.findByRole('combobox', { name: 'Project' }))
    await user.click(await screen.findByRole('option', { name: HANG.name }))
    await user.type(screen.getByLabelText('Email address'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Send invitation' }))
    expect(client.sendInvitation).toHaveBeenCalledWith({
      email: OPEN.email, roleSlug: 'member', project: { id: 'p1', roleSlug: 'project-contributor' },
    })
    expect(await screen.findByTestId('open-invitation')).toHaveTextContent('Opens on joining: Haus am Hang (Contributor)')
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
