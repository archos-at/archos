import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { toast } from 'sonner'
import { ProjectMembersForm } from './project-members-form'

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}))

const members = [
  {
    organizationMembershipId: 'om_1',
    userId: 'user_1',
    email: 'ada@studio.at',
    name: 'Ada Lovelace',
    profilePictureUrl: 'https://cdn.example.com/ada.png',
    role: 'project-admin',
  },
  {
    organizationMembershipId: 'om_2',
    userId: 'user_2',
    email: 'grace@studio.at',
    name: 'Grace Hopper',
    profilePictureUrl: null,
    role: null,
  },
]

const mockFetch = (ok: boolean, body: unknown) =>
  vi.fn().mockResolvedValue({
    ok,
    json: async () => body,
  })

const openAdd = async (): Promise<void> =>
  userEvent.click(await screen.findByRole('button', { name: 'Add a member' }))

describe('ProjectMembersForm', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch(true, { members }))
  })

  test('managers get the people first, a way to add one, and role controls', async () => {
    render(<ProjectMembersForm projectId="p1" canManage />)

    expect(await screen.findByText('Ada Lovelace')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Add a member' })).toBeDefined()
    expect(screen.queryByLabelText('Member')).toBeNull()
    expect(screen.getAllByLabelText(/Project role for/i).length).toBe(2)
    expect(screen.getByRole('textbox')).toHaveClass('h-8')
  })

  test('non-managers see a dignified read-only roster, no controls', async () => {
    render(<ProjectMembersForm projectId="p1" canManage={false} />)

    expect(await screen.findByText('Grace Hopper')).toBeDefined()
    expect(screen.getByText(/Read-only access/i)).toBeDefined()
    expect(screen.queryByText(/Add a member/i)).toBeNull()
    expect(screen.queryByLabelText(/Project role for/i)).toBeNull()
    expect(screen.getByText('Admin')).toBeDefined()
    expect(screen.getByText('No access')).toBeDefined()
  })

  test('someone who manages the office always has access, and is counted so', async () => {
    vi.stubGlobal('fetch', mockFetch(true, { members: [members[0], { ...members[1], officeAccess: true }] }))
    render(<ProjectMembersForm projectId="p1" canManage />)
    expect(await screen.findByLabelText('Project role for Grace Hopper')).toHaveTextContent('Always has access')
    expect(screen.getByTestId('office-access')).toBeInTheDocument()
    expect(screen.getByText(/^2 with access to this project/)).toBeInTheDocument()
  })

  test('an address outside the office is offered an invitation by who may send one', async () => {
    let answer = (): void => undefined
    const answered = new Promise<void>((resolve) => { answer = resolve })
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? (await answered, { ok: true, status: 201, json: async () => ({ invitation: { id: 'inv_1', email: 'maria@studio.at', roleSlug: 'member', expiresAt: '2027-01-01T00:00:00.000Z', expired: false, projects: [] } }) })
        : { ok: true, json: async () => ({ members }) }
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage canInvite />)
    await openAdd()
    await user.type(await screen.findByLabelText('Member'), 'maria@studio.at')
    await user.click(screen.getByRole('button', { name: 'Add member' }))
    await user.click(await screen.findByRole('button', { name: 'Invite to the office' }))
    expect(screen.getByLabelText('Member')).toBeDisabled()
    expect(screen.getByLabelText('Role')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add member' })).toBeDisabled()
    answer()
    expect(await screen.findByTestId('office-invitation-sent')).toHaveTextContent('Invitation sent to maria@studio.at')
    expect(screen.getByLabelText('Role')).toBeEnabled()
    const sent = fetchMock.mock.calls.find(([url]) => url === '/api/organization/invitations')
    expect(JSON.parse(String(sent?.[1]?.body))).toEqual({
      email: 'maria@studio.at', project: { id: 'p1', roleSlug: 'project-contributor' },
    })
  })

  test('suggests the org roster on focus, members without access first', async () => {
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage />)

    await openAdd()
    await user.click(await screen.findByLabelText('Member'))

    const listbox = screen.getByRole('listbox')
    const options = within(listbox).getAllByRole('option')
    expect(options.length).toBe(2)
    expect(options[0].textContent).toContain('Grace Hopper')
    expect(options[0].textContent).toContain('No access')
    expect(options[1].textContent).toContain('Ada Lovelace')
    expect(options[1].textContent).toContain('Admin')
  })

  test('stays open while a member is being added, so a late answer closes no newer entry', async () => {
    let answer = (_: unknown): void => undefined
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? new Promise((resolve) => (answer = resolve)) : { ok: true, json: async () => ({ members }) }
    ))
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage />)
    await openAdd()
    await user.type(await screen.findByLabelText('Member'), 'grace')
    await user.click(await screen.findByRole('option', { name: /Grace Hopper/ }))
    await user.click(screen.getByRole('button', { name: 'Add member' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByTestId('project-member-add-dialog')).toBeInTheDocument()

    answer({ ok: true, status: 201, json: async () => ({}) })
    await waitFor(() => expect(screen.queryByTestId('project-member-add-dialog')).not.toBeInTheDocument())
  })

  test('opens empty again after an abandoned entry', async () => {
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage />)
    await openAdd()
    await user.type(await screen.findByLabelText('Member'), 'grace')
    await user.keyboard('{Escape}{Escape}')
    await waitFor(() => expect(screen.queryByTestId('project-member-add-dialog')).not.toBeInTheDocument())

    await openAdd()
    expect(await screen.findByLabelText('Member')).toHaveValue('')
  })

  test('filters suggestions as you type and fills the email on pick', async () => {
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage />)

    await openAdd()
    const input = await screen.findByLabelText('Member')
    await user.type(input, 'grace')

    const listbox = screen.getByRole('listbox')
    expect(within(listbox).queryByText('Ada Lovelace')).toBeNull()

    await user.click(within(listbox).getByRole('option'))
    expect(input).toHaveValue('grace@studio.at')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('supports keyboard selection with arrow keys and Enter', async () => {
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage />)

    await openAdd()
    const input = await screen.findByLabelText('Member')
    await user.click(input)
    await user.keyboard('{ArrowDown}{Enter}')

    expect(input).toHaveValue('ada@studio.at')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('keeps the roster card, its heading and its rows while the members load', () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => undefined)))
    render(<ProjectMembersForm projectId="p1" canManage />)

    const loading = screen.getByTestId('project-members-loading')
    expect(loading.textContent).toContain('Members')
    expect(loading.querySelectorAll('[data-slot="item"]')).toHaveLength(3)
  })

  test('surfaces a load failure with a retry button', async () => {
    vi.stubGlobal('fetch', mockFetch(false, {}))
    render(<ProjectMembersForm projectId="p1" canManage />)

    expect(await screen.findByText(/Couldn't load members/i)).toBeDefined()
    await waitFor(() => expect(screen.getByRole('button', { name: /Try again/i })).toBeDefined())
  })

  test('changing your own row requires explicit confirmation, and is not applied until confirmed', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(true, { members })
    vi.stubGlobal('fetch', fetchMock)

    render(<ProjectMembersForm projectId="p1" canManage currentMembershipId="om_1" />)

    await screen.findByText('Ada Lovelace')
    expect(screen.getByText('You')).toBeDefined()

    await user.click(screen.getByLabelText('Project role for Ada Lovelace'))
    await user.click(await screen.findByRole('option', { name: /No project access/i }))

    const postCallsBeforeConfirm = fetchMock.mock.calls.filter(
      ([, init]) => init?.method === 'POST'
    )
    expect(postCallsBeforeConfirm.length).toBe(0)
    expect(await screen.findByText(/^Remove your own access\?$/)).toBeDefined()
    expect(screen.getByText(/You'll lose the ability to see or manage it/i)).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(/^Remove your own access\?$/)).toBeNull()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').length).toBe(0)

    await user.click(screen.getByLabelText('Project role for Ada Lovelace'))
    await user.click(await screen.findByRole('option', { name: /No project access/i }))
    await user.click(await screen.findByRole('button', { name: /Remove my access/i }))

    await waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
      expect(postCalls.length).toBe(1)
    })
  })

  test("changing another member's row is unaffected by the self-row guard (no confirm dialog)", async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(true, { members })
    vi.stubGlobal('fetch', fetchMock)

    render(<ProjectMembersForm projectId="p1" canManage currentMembershipId="om_1" />)

    await screen.findByText('Grace Hopper')
    await user.click(screen.getByLabelText('Project role for Grace Hopper'))
    await user.click(await screen.findByRole('option', { name: /Viewer/i }))

    await waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
      expect(postCalls.length).toBe(1)
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('"Add member" on someone who already has a different role confirms the role change instead of silently downgrading', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch(true, { members })
    vi.stubGlobal('fetch', fetchMock)

    render(<ProjectMembersForm projectId="p1" canManage />)

    await openAdd()
    const input = await screen.findByLabelText('Member')
    await user.type(input, 'ada@studio.at')

    await user.click(screen.getByRole('button', { name: 'Add member' }))

    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').length).toBe(0)
    expect(await screen.findByText(/Change their role instead/i)).toBeDefined()
    expect(screen.getByText(/already has Admin access/i)).toBeDefined()

    await user.click(screen.getByRole('button', { name: /Change role to Contributor/i }))

    await waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
      expect(postCalls.length).toBe(1)
      expect(JSON.parse(postCalls[0][1]?.body as string)).toEqual({
        organizationMembershipId: 'om_1',
        roleSlug: 'project-contributor',
      })
    })
  })

  test('a roster that did not load says so once, in the page, with a way to try again', async () => {
    vi.mocked(toast.error).mockClear()
    vi.stubGlobal('fetch', mockFetch(false, {}))
    render(<ProjectMembersForm projectId="p1" canManage />)

    await screen.findByTestId('load-error-retry')
    expect(screen.getAllByText("Couldn't load members")).toHaveLength(1)
    expect(toast.error).not.toHaveBeenCalled()

    vi.stubGlobal('fetch', mockFetch(true, { members }))
    await userEvent.click(screen.getByTestId('load-error-retry'))
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument()
  })

  test('a role that was not changed is told once, in words that are not the server’s', async () => {
    vi.mocked(toast.error).mockClear()
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? { ok: false, status: 500, json: async () => ({ error: 'Internal Server Error' }) }
        : { ok: true, json: async () => ({ members }) }
    ))
    const user = userEvent.setup()
    render(<ProjectMembersForm projectId="p1" canManage />)
    await user.click(await screen.findByLabelText('Project role for Grace Hopper'))
    await user.click(await screen.findByRole('option', { name: /Admin/ }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The role was not changed. Please try again.', expect.anything()))
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
