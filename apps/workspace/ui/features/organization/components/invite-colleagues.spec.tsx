import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { ApiRequestError } from '@/adapters/api/api-error'
import { render, screen } from '@/test-utils'

const client = vi.hoisted(() => ({ listInvitations: vi.fn(), sendInvitation: vi.fn(), resendInvitation: vi.fn(), withdrawInvitation: vi.fn() }))
vi.mock('@/adapters/api/invitations-client', () => client)

import { InviteColleagues } from './invite-colleagues'

const OPEN = { id: 'inv_1', email: 'maria@office.example', roleSlug: 'member', expiresAt: '2027-01-01T00:00:00.000Z', expired: false, projects: [] as object[] }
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
    await user.type(screen.getByLabelText('Email addresses'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Invite' }))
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
    await user.type(screen.getByLabelText('Email addresses'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(client.sendInvitation).toHaveBeenCalledWith({
      email: OPEN.email, roleSlug: 'member', project: { id: 'p1', roleSlug: 'project-contributor' },
    })
    expect(await screen.findByTestId('open-invitation')).toHaveTextContent('Opens on joining: Haus am Hang (Contributor)')
  })

  test('says why an invitation was refused', async () => {
    client.sendInvitation.mockRejectedValue(new ApiRequestError('no', 409, 'already-member'))
    const user = userEvent.setup()
    render(<InviteColleagues />)
    await user.type(screen.getByLabelText('Email addresses'), OPEN.email)
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(await screen.findByText('maria@office.example: This person is already in your office.')).toBeInTheDocument()
  })

  test('invites a pasted list one by one, and keeps only who was refused', async () => {
    client.sendInvitation.mockImplementation(async ({ email }: { email: string }) => {
      if (email === 'jo@office.example') throw new ApiRequestError('no', 409, 'already-member')
      return { ...OPEN, email }
    })
    const user = userEvent.setup()
    render(<InviteColleagues />)
    const field = screen.getByLabelText('Email addresses')
    await user.click(field)
    await user.paste('Maria <maria@office.example>, jo@office.example; kim@office.example')
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(await screen.findByText('jo@office.example: This person is already in your office.')).toBeInTheDocument()
    expect(client.sendInvitation.mock.calls.map(([sent]) => sent.email)).toEqual([
      'maria@office.example', 'jo@office.example', 'kim@office.example',
    ])
    expect(field).toHaveValue('jo@office.example')
  })

  test('names the word that is no address, and sends nothing', async () => {
    const user = userEvent.setup()
    render(<InviteColleagues />)
    await user.type(screen.getByLabelText('Email addresses'), 'maria@office.example, jo@office')
    await user.click(screen.getByRole('button', { name: 'Invite' }))
    expect(await screen.findByText('“jo@office” is not a valid email address.')).toBeInTheDocument()
    expect(client.sendInvitation).not.toHaveBeenCalled()
  })
})

describe('an invitation nobody has accepted', () => {
  const listed = (invitation: object) =>
    client.listInvitations.mockResolvedValue({ invitations: [invitation], roles: [{ slug: 'member', name: 'Member' }], projects: [] })

  test('is withdrawn only after a yes', async () => {
    listed(OPEN)
    const user = userEvent.setup()
    render(<InviteColleagues />)
    await user.click(await screen.findByRole('button', { name: `Withdraw the invitation to ${OPEN.email}` }))
    expect(client.withdrawInvitation).not.toHaveBeenCalled()
    listed({ ...OPEN, id: 'inv_2', email: 'jo@office.example' })
    await user.click(await screen.findByRole('button', { name: 'Withdraw' }))
    expect(client.withdrawInvitation).toHaveBeenCalledWith('inv_1')
    expect(await screen.findByText('jo@office.example')).toBeInTheDocument()
  })

  test('says when it ran out, and can be sent again', async () => {
    listed({ ...OPEN, expired: true })
    const user = userEvent.setup()
    render(<InviteColleagues />)
    expect(await screen.findByTestId('open-invitation')).toHaveTextContent('Member · expired on')
    expect(screen.queryByRole('button', { name: /Withdraw/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: `Send the invitation to ${OPEN.email} again` }))
    expect(client.resendInvitation).toHaveBeenCalledWith('inv_1')
  })
})
