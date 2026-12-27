import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

import { capturePosthog } from '@/lib/analytics/posthog'
import { render, screen, waitFor } from '@/test-utils'
import { ADDRESS_VARIANTS, PROJECT_ID, fixtureAddressClient } from '@/app/dev/inbound-mail/fixtures'
import type { InboundMailAddressClient } from '@/features/inbound-mail/address-value'
import { MailAddressCard } from './mail-address-card'

const ADDRESS = 'project+bauplatz-12-wohnbau-seestadt.k3x7q2m5p4ab@inbox.example.org'

function refusing(status: number): InboundMailAddressClient {
  const client = fixtureAddressClient(ADDRESS_VARIANTS.member)
  return { ...client, get: vi.fn(() => Promise.reject(Object.assign(new Error('refused'), { status }))) }
}

describe('MailAddressCard', () => {
  it('shows the project address, copies it with one click, and says where its mail lands', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true })
    render(<MailAddressCard projectId={PROJECT_ID} client={fixtureAddressClient(ADDRESS_VARIANTS.member)} />)

    const card = await screen.findByTestId('profile-mail-address')
    expect(card).toHaveTextContent(ADDRESS)
    expect(card).toHaveTextContent('Mail sent to this address lands in the project’s documents, under Project mail.')
    expect(card).not.toHaveTextContent(/replace|rotate/i)

    await user.click(screen.getByRole('button', { name: /^Copy:/ }))
    expect(writeText).toHaveBeenCalledWith(ADDRESS)
    await waitFor(() => expect(capturePosthog).toHaveBeenCalledWith('inbound_mail_address_copied', { surface: 'setup' }))
  })

  it.each([
    ['the project has no address yet', ADDRESS_VARIANTS.off],
    ['this installation receives no mail', ADDRESS_VARIANTS.unavailable],
  ])('draws nothing when %s', async (_, fixture) => {
    const client = fixtureAddressClient(fixture)
    const get = vi.spyOn(client, 'get')
    render(<MailAddressCard projectId={PROJECT_ID} client={client} />)
    await waitFor(() => expect(get).toHaveBeenCalled())
    expect(screen.queryByTestId('profile-mail-address')).not.toBeInTheDocument()
  })

  it.each([
    ['the feature is off for the office', 404],
    ['the reader may not see the project’s mail', 403],
  ])('draws nothing when %s, as the route refuses', async (_, status) => {
    const client = refusing(status)
    render(<MailAddressCard projectId={PROJECT_ID} client={client} />)
    await waitFor(() => expect(client.get).toHaveBeenCalled())
    expect(screen.queryByTestId('profile-mail-address')).not.toBeInTheDocument()
  })
})
