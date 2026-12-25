import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { InviteToOffice } from './invite-to-office'

afterEach(() => vi.unstubAllGlobals())

const refusedWith = async (status: number, reason?: string) => {
  vi.stubGlobal('fetch', async () => Response.json({ error: 'refused', details: { reason } }, { status }))
  render(<InviteToOffice email="maria@studio.at" />)
  await userEvent.click(screen.getByRole('button', { name: 'Invite to the office' }))
}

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
