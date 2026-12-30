import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { InviteToOffice } from './invite-to-office'

afterEach(() => vi.unstubAllGlobals())

const refusedWith = async (status: number, reason?: string) => {
  vi.stubGlobal('fetch', async () => Response.json({ error: 'refused', details: { reason } }, { status }))
  render(<InviteToOffice email="maria@studio.at" projectId="p1" roleSlug="project-editor" onSending={vi.fn()} />)
  await userEvent.click(screen.getByRole('button', { name: 'Invite to the office' }))
}

describe('an invitation from a project', () => {
  test.each([
    ['with the project', [{ id: 'p1', name: 'Haus am Hang', roleSlug: 'project-editor' }], 'this project opens to them as Editor'],
    ['without the project', [], 'give them a role in this project here'],
  ])('%s says what happens when they join', async (_, projects, text) => {
    const invitation = { id: 'inv_1', email: 'maria@studio.at', roleSlug: 'member', expiresAt: '2027-01-01T00:00:00Z', expired: false, projects }
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ invitation }, { status: 201 }))
    vi.stubGlobal('fetch', fetch)
    render(<InviteToOffice email="maria@studio.at" projectId="p1" roleSlug="project-editor" onSending={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Invite to the office' }))
    expect(await screen.findByTestId('office-invitation-sent')).toHaveTextContent(text)
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({
      email: 'maria@studio.at', project: { id: 'p1', roleSlug: 'project-editor' },
    })
  })
})

describe('an invitation the office refuses', () => {
  test.each([
    ['already-member', 'This person is already in your office.'],
    ['unknown-role', 'Your office no longer has this role. Reload the page.'],
    ['role-exceeds-own', 'You can only give a role whose permissions you hold yourself.'],
  ])('%s says so, and does not offer the same try again', async (reason, text) => {
    await refusedWith(409, reason)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Invite to the office' })).toBeNull()
  })

  test('anything else can be tried again', async () => {
    await refusedWith(502)
    expect(await screen.findByText(/Try again/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Invite to the office' })).toBeEnabled()
  })
})
