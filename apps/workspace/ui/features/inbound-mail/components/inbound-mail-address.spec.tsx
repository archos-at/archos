import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
const download = vi.hoisted(() => ({ start: vi.fn() }))
vi.mock('@/lib/browser-download', () => ({ startBrowserDownload: download.start, downloadFetched: vi.fn() }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

import { toast } from 'sonner'
import { render, screen, waitFor, within } from '@/test-utils'
import { ADDRESS_VARIANTS, PROJECT_ID, PROJECT_NAME, fixtureAddressClient } from '@/app/dev/inbound-mail/fixtures'
import {
  INBOUND_MAIL_MAX_ATTACHMENT_BYTES,
  INBOUND_MAIL_MAX_MESSAGE_BYTES,
} from '@/lib/inbound-mail/inbound-mail-vocabulary'
import type { AddressState } from '../hooks/use-inbound-mail-address'
import { InboundMailAddressCard, InboundMailAddressDialog, InboundMailAddressTile } from './inbound-mail-address'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'

const MIB = 1024 * 1024
const ADDRESS = 'project+bauplatz-12-wohnbau-seestadt.k3x7q2m5p4ab@inbox.example.org'

const APP_CONFIG: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv({}) }

beforeEach(() => {
  vi.clearAllMocks()
  URL.createObjectURL = vi.fn(() => 'blob:card')
  URL.revokeObjectURL = vi.fn()
})

function ready(variant: string): AddressState {
  const address = ADDRESS_VARIANTS[variant]
  if (typeof address === 'string') throw new Error(`${variant} is no address`)
  return { kind: 'ready', address }
}

async function openSetup(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByTestId('address-setup-toggle'))
  return screen.getByTestId('address-setup')
}

describe('InboundMailAddressCard', () => {
  it.each<[string, AddressState, string]>([
    ['the address', ready('manager'), 'address-value'],
    ['that there is none', ready('off'), 'address-none'],
    ['that receiving mail is not set up', ready('unavailable'), 'address-unavailable'],
    ['that it could not be read', { kind: 'error' }, 'load-error-retry'],
  ])('opens with %s when the server read it, and asks nothing', (_case, initial, testId) => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const get = vi.spyOn(client, 'get')
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} initial={initial} />)
    expect(screen.getByTestId(testId)).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
  })

  it('hands the address on by a new email that carries it and says what it is for', async () => {
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS.manager)} />)
    const share = await screen.findByTestId('address-share')
    expect(within(screen.getByTestId('address-hand-on-share')).getByText(/Opens a new email with the address/)).toBeInTheDocument()
    const href = decodeURIComponent(share.getAttribute('href') ?? '')
    expect(href).toMatch(/^mailto:\?subject=Project mail address of Bauplatz 12/)
    expect(href).toContain(ADDRESS)
    expect(href).toContain('Put this address in Cc when you write about the project')
  })

  it('tells a member nothing about the office’s own signing: that is a manager’s to fix', async () => {
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS.member)} />)
    await openSetup()
    expect(screen.queryByTestId('own-domain-dkim')).not.toBeInTheDocument()
  })

  it('replaces the address from the ⋯ menu, behind a warning that says what happens to the old one and to waiting mail', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const rotate = vi.spyOn(client, 'rotate')
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} />)
    await userEvent.click(await screen.findByTestId('address-manage'))
    expect(await screen.findByTestId('address-rotate')).toHaveTextContent('The current one stops working at once.')
    expect(screen.getByTestId('address-switch-off')).toHaveTextContent('New mail to the project no longer arrives.')
    await userEvent.click(screen.getByTestId('address-rotate'))
    expect(screen.getByText(/The current address stops working at once. Mail sent to it goes back to its sender as undeliverable/)).toBeInTheDocument()
    expect(screen.getByText(/Mail already waiting in Project mail stays there and can still be filed/)).toBeInTheDocument()
    expect(screen.getByText(/no longer filed without a click in any mail thread/)).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('address-rotate-confirm'))
    await waitFor(() => expect(rotate).toHaveBeenCalledWith(PROJECT_ID))
    expect(toast.success).toHaveBeenCalledWith('New address created')
    expect(await screen.findByText('project+bauplatz-12-wohnbau-seestadt.w6n2c4r7t3qz@inbox.example.org')).toBeInTheDocument()
  })

  it('says, before switching off, that the address does not come back and waiting mail stays', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const remove = vi.spyOn(client, 'remove')
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} />)
    await userEvent.click(await screen.findByTestId('address-manage'))
    await userEvent.click(await screen.findByTestId('address-switch-off'))
    expect(screen.getByText(/This address does not come back/)).toBeInTheDocument()
    expect(screen.getByText(/Mail already waiting in Project mail stays there/)).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('address-switch-off-confirm'))
    await waitFor(() => expect(remove).toHaveBeenCalledWith(PROJECT_ID))
  })

  it('offers a member no way to change it', async () => {
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS.member)} />)
    await screen.findByTestId('inbound-mail-address')
    expect(screen.queryByTestId('address-manage')).not.toBeInTheDocument()
  })

  it('lets a manager create a missing address, and tells a member whom to ask', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.off)
    const create = vi.spyOn(client, 'create')
    const { unmount } = render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} />)
    await userEvent.click(await screen.findByTestId('address-create'))
    await waitFor(() => expect(create).toHaveBeenCalled())
    unmount()
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS['off-member'])} />)
    expect(await screen.findByText(/Ask someone who manages the project/)).toBeInTheDocument()
  })

  it('says when this installation receives no mail, and when the address failed to load', async () => {
    const { unmount } = render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS.unavailable)} />)
    expect(await screen.findByTestId('address-unavailable')).toBeInTheDocument()
    unmount()
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient('error')} />)
    expect(await screen.findByText('The project mail address could not be loaded.')).toBeInTheDocument()
  })

  it('says under the setup how often the office’s own mail arrives confirmed, or that its domain signs nothing', async () => {
    const { unmount } = render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS.manager)} />)
    expect(await openSetup()).toContainElement(screen.getByTestId('own-domain-dkim'))
    expect(screen.getByTestId('own-domain-dkim')).toHaveTextContent('94 % of your office’s mail')
    unmount()
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS['own-dkim-missing'])} />)
    await openSetup()
    expect(screen.getByTestId('own-domain-dkim')).toHaveAttribute('data-state', 'missing')
  })

  it('links the guide and the signing help into the website the server names, in the reader’s language', async () => {
    const config: AppConfig = { ...APP_CONFIG, publicSiteUrl: 'https://site.example.test' }
    render(
      <AppConfigProvider config={config}>
        <InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS['own-dkim-missing'])} />
      </AppConfigProvider>
    )
    expect(await screen.findByRole('link', { name: /Guide/ })).toHaveAttribute('href', 'https://site.example.test/en/project-mail/')
    await openSetup()
    expect(screen.getByRole('link', { name: /does not sign/ })).toHaveAttribute('href', 'https://site.example.test/en/project-mail/#dkim')
  })

  it('shows no link into the website when the server names none, rather than a wrong one', async () => {
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS['own-dkim-missing'])} />)
    await openSetup()
    expect(screen.getByTestId('own-domain-dkim')).toHaveTextContent('does not sign')
    expect(screen.queryByRole('link', { name: /Guide/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /does not sign/ })).not.toBeInTheDocument()
  })
})

describe('InboundMailAddressCard: the setup for whoever runs the office’s mail', () => {
  it('lets a manager register an existing project address, explains what it does, and saves it lowercase', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const save = vi.spyOn(client, 'setForwardedFrom')
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} />)
    await openSetup()
    expect(screen.getByTestId('address-forwards')).toHaveTextContent('A mail to one of these addresses that your office redirects here counts as sent to the project.')
    expect(screen.getByTestId('address-forwards-none')).toBeInTheDocument()
    await userEvent.type(screen.getByTestId('address-forward-input'), 'Bauplatz12@Huber-Architektur.at{Enter}')
    await waitFor(() => expect(save).toHaveBeenCalledWith(PROJECT_ID, ['bauplatz12@huber-architektur.at']))
    expect(await screen.findByTestId('address-forward')).toHaveTextContent('bauplatz12@huber-architektur.at')
    expect(screen.getByTestId('address-forward-input')).toHaveValue('')
    expect(toast.success).toHaveBeenCalledWith('Saved')
  })

  it('says why it refuses what is not an address, or the project address itself, before saving anything', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const save = vi.spyOn(client, 'setForwardedFrom')
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} />)
    await openSetup()
    await userEvent.type(screen.getByTestId('address-forward-input'), 'kienberg{Enter}')
    expect(screen.getByTestId('address-forward-problem')).toHaveTextContent('Enter an email address')
    await userEvent.clear(screen.getByTestId('address-forward-input'))
    await userEvent.type(screen.getByTestId('address-forward-input'), `${ADDRESS}{Enter}`)
    expect(screen.getByTestId('address-forward-problem')).toHaveTextContent('Enter your office’s address')
    expect(save).not.toHaveBeenCalled()
  })

  it('removes one, and shows a member the list without a way to change it', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.forwards)
    const save = vi.spyOn(client, 'setForwardedFrom')
    const { unmount } = render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={client} />)
    await openSetup()
    await userEvent.click(screen.getAllByTestId('address-forward-remove')[0])
    await waitFor(() => expect(save).toHaveBeenCalledWith(PROJECT_ID, ['seestadt-wohnbau@huber-architektur.at']))
    unmount()
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS['forwards-member'])} />)
    await openSetup()
    expect(screen.getByTestId('address-forward')).toHaveTextContent('bauplatz12@huber-architektur.at')
    expect(screen.queryByTestId('address-forward-input')).toBeNull()
    expect(screen.queryByTestId('address-forward-remove')).toBeNull()
  })
})

describe('the size a mail may have', () => {
  it('states the limit beside the address, from the server’s constant, what a larger mail meets, and the upload for it', async () => {
    render(<InboundMailAddressCard projectId={PROJECT_ID} projectName={PROJECT_NAME} client={fixtureAddressClient(ADDRESS_VARIANTS.member)} />)
    const line = await screen.findByTestId('address-size-limit')
    expect(INBOUND_MAIL_MAX_MESSAGE_BYTES).toBe(25 * MIB)
    expect(line).toHaveTextContent(
      `Up to 25 MB per mail, attachments together about ${Math.floor(INBOUND_MAIL_MAX_ATTACHMENT_BYTES / MIB)} MB. A larger mail goes back to its sender as undeliverable. Upload larger files directly`
    )
    expect(line).toHaveTextContent('about 18 MB')
    expect(screen.getByTestId('address-upload-instead')).toHaveAttribute('href', `/app/projects/${PROJECT_ID}/files`)
  })
})

describe('InboundMailAddressDialog', () => {
  it('reads the address only while open, and leads with the one sentence before the address', async () => {
    const client = fixtureAddressClient(ADDRESS_VARIANTS.manager)
    const get = vi.spyOn(client, 'get')
    const { rerender } = render(<InboundMailAddressDialog projectId={PROJECT_ID} projectName={PROJECT_NAME} open={false} onOpenChange={vi.fn()} client={client} />)
    expect(get).not.toHaveBeenCalled()
    rerender(<InboundMailAddressDialog projectId={PROJECT_ID} projectName={PROJECT_NAME} open onOpenChange={vi.fn()} client={client} />)
    const lead = await screen.findByTestId('address-lead')
    expect(lead).toHaveTextContent('Put this address in Cc when you write about the project. The replies then land in Project mail under Documents.')
    expect(lead.compareDocumentPosition(await screen.findByText(ADDRESS)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('address-held')).toHaveTextContent('Everything else waits in Project mail until someone files it; mail from outside the office for 14 days.')
    expect(get).toHaveBeenCalledTimes(1)
  })
})

describe('InboundMailAddressTile', () => {
  it('stands with the page and asks nothing', () => {
    render(<InboundMailAddressTile projectId={PROJECT_ID} projectName={PROJECT_NAME} address={ADDRESS} />)
    expect(screen.getByTestId('inbound-mail-address-tile')).toHaveTextContent(ADDRESS)
  })
})
