import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { GuestInvitePanel } from './guest-invite'

const list = vi.hoisted(() => vi.fn())
vi.mock('@/lib/guest-review/client', () => ({ listGuestLinks: list, inviteGuest: vi.fn(), revokeGuestLink: vi.fn() }))

describe('the guest links of a sheet', () => {
  it('says that they could not be read, instead of showing none, and reads them again', async () => {
    list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    render(<GuestInvitePanel documentId="doc_1" onInvited={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded')

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
