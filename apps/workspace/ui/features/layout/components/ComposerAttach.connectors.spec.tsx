import type { ReactNode } from 'react'
import { act, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ConnectorSwitches } from '@/features/chat/connector-switches'
import { resetConnectorChoices } from '@/features/chat/lib/connector-choices'
import type { ConnectorView } from '@/lib/connectors/wire'
import { server } from '@/mocks/server'
import { publishThreadSharing, resetThreadSharing } from '@/shared/collaboration/thread-sharing'
import { ComposerAttach } from './ComposerAttach'

const DRIVE = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
const NOTION = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

const connector = (id: string, name: string, patch: Partial<ConnectorView> = {}): ConnectorView => ({
  id,
  name,
  icon: null,
  url: 'https://service.example/mcp',
  forOffice: false,
  signIn: 'automatic',
  status: 'signed_in',
  mayRemove: true,
  paused: false,
  toolsReadAt: null,
  tools: [],
  ...patch,
})

const serveConnectors = (connectors: ConnectorView[], mayAddOwn = true) =>
  server.use(http.get('/api/connectors', () => HttpResponse.json({ connectors, mayAddOwn, mayAddForOffice: false })))

const switched: unknown[] = []
const serveChat = (off: string[] = []) => {
  const state = () => HttpResponse.json({ connectors: [{ id: DRIVE, name: 'Google Drive', icon: null, on: !off.includes(DRIVE) }] })
  server.use(
    http.get('/api/conversations/c-1/connectors', state),
    http.put('/api/conversations/c-1/connectors', async ({ request }) => {
      const change = (await request.json()) as { connectorId: string; on: boolean }
      switched.push(change)
      off.splice(0, off.length, ...(change.on ? [] : [change.connectorId]))
      return state()
    })
  )
}

const attach = (connectors?: ReactNode) => (
  <ComposerAttach
    acceptedTypes=".pdf"
    photos={{ available: false, reason: 'not-enabled' }}
    disabled={false}
    refusal={null}
    personal={false}
    onFiles={vi.fn()}
    connectors={connectors}
  />
)

async function openConnectors(conversationId: string | null) {
  const user = userEvent.setup()
  render(attach(<ConnectorSwitches conversationId={conversationId} />))
  await user.click(screen.getByRole('button', { name: 'Add to this chat' }))
  await screen.findByTestId('composer-attach-menu')
  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowRight}')
  return { user, menu: await screen.findByTestId('composer-connectors-menu') }
}

afterEach(() => {
  switched.length = 0
  act(() => {
    resetConnectorChoices()
    resetThreadSharing()
  })
})

describe('connectors in the attach menu', () => {
  test('without connectors a mouse still opens the file picker straight away', async () => {
    render(attach())
    await userEvent.click(screen.getByRole('button', { name: 'Attach files' }))
    expect(screen.queryByTestId('composer-attach-menu')).toBeNull()
  })

  test('lists each connector as a switch, reached by keyboard, and one press sends the change', async () => {
    serveConnectors([connector(DRIVE, 'Google Drive')])
    serveChat()
    const { user, menu } = await openConnectors('c-1')

    const drive = await within(menu).findByRole('menuitemcheckbox', { name: 'Google Drive' })
    expect(drive).toHaveAttribute('aria-checked', 'true')
    await user.click(drive)

    expect(drive).toHaveAttribute('aria-checked', 'false')
    await waitFor(() => expect(switched).toEqual([{ connectorId: DRIVE, on: false }]))
    expect(menu).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Manage connectors' })).toHaveAttribute('href', '/app/profile/connectors')
  })

  test('shows what the chat stored before', async () => {
    serveConnectors([connector(DRIVE, 'Google Drive')])
    serveChat([DRIVE])
    const { menu } = await openConnectors('c-1')

    expect(await within(menu).findByRole('menuitemcheckbox', { name: 'Google Drive' })).toHaveAttribute('aria-checked', 'false')
  })

  test('a choice made while the menu reads the chat again is not undone by that read', async () => {
    const list = Promise.withResolvers<void>()
    let reads = 0
    serveChat()
    server.use(
      http.get('/api/connectors', async () => {
        reads += 1
        if (reads > 1) await list.promise
        return HttpResponse.json({ connectors: [connector(DRIVE, 'Google Drive')], mayAddOwn: true, mayAddForOffice: false })
      })
    )
    const { user } = await openConnectors('c-1')
    await screen.findByRole('menuitemcheckbox', { name: 'Google Drive' })
    await user.keyboard('{ArrowLeft}{ArrowRight}')
    await waitFor(() => expect(reads).toBe(2))
    const drive = await screen.findByRole('menuitemcheckbox', { name: 'Google Drive' })
    await user.click(drive)
    await waitFor(() => expect(switched).toHaveLength(1))
    list.resolve()
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)))

    expect(drive).toHaveAttribute('aria-checked', 'false')
  })

  test('before the chat exists the choice stays here and nothing is sent', async () => {
    serveConnectors([connector(DRIVE, 'Google Drive')])
    const { user, menu } = await openConnectors(null)

    const drive = await within(menu).findByRole('menuitemcheckbox', { name: 'Google Drive' })
    await user.click(drive)

    expect(drive).toHaveAttribute('aria-checked', 'false')
    expect(switched).toEqual([])
  })

  test('one the person cannot use now has no switch and leads to it on the connectors page', async () => {
    serveConnectors([connector(DRIVE, 'Google Drive', { status: 'expired' }), connector(NOTION, 'Notion', { paused: true })])
    const { menu } = await openConnectors(null)

    const [drive, notion] = await within(menu).findAllByTestId('connector-unusable')
    expect(drive).toHaveAccessibleName('Google Drive Not signed in')
    expect(notion).toHaveAccessibleName('Notion Paused')
    expect(drive).toHaveAttribute('href', `/app/profile/connectors?connector=${DRIVE}`)
    expect(within(menu).queryByRole('menuitemcheckbox')).toBeNull()
  })

  test('shows each service’s own icon, and its first letter where there is none', async () => {
    const icon = `/api/connectors/${DRIVE}/icon?v=1`
    serveConnectors([connector(DRIVE, 'Google Drive', { icon }), connector(NOTION, 'Notion', { status: 'signed_out' })])
    const { menu } = await openConnectors(null)

    const drive = await within(menu).findByRole('menuitemcheckbox', { name: 'Google Drive' })
    const notion = within(menu).getByTestId('connector-unusable')
    expect(drive.querySelector('[data-slot="connector-icon"] img')).toHaveAttribute('src', icon)
    expect(notion.querySelector('[data-slot="connector-icon"]')).toHaveTextContent(/^N$/)
    expect(notion).toHaveAccessibleName('Notion Not signed in')
  })

  test('someone without any connector is led to adding one, or only to the page where they may not', async () => {
    serveConnectors([])
    const { menu } = await openConnectors(null)
    expect(await within(menu).findByRole('menuitem', { name: 'Add connector' })).toHaveAttribute('href', '/app/profile/connectors')
  })

  test('someone who may not add any is not told to', async () => {
    serveConnectors([], false)
    const { menu } = await openConnectors(null)
    expect(await within(menu).findByRole('menuitem', { name: 'Manage connectors' })).toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: 'Add connector' })).toBeNull()
  })

  test('a list that did not load can be asked for again', async () => {
    server.use(http.get('/api/connectors', () => HttpResponse.json({ error: 'down' }, { status: 502 }), { once: true }))
    const { user, menu } = await openConnectors(null)
    serveConnectors([connector(DRIVE, 'Google Drive')])
    await user.click(await within(menu).findByRole('menuitem', { name: 'Try again' }))
    expect(await within(menu).findByRole('menuitemcheckbox', { name: 'Google Drive' })).toBeInTheDocument()
  })

  test('in a chat other people read the entry is disabled and says why', async () => {
    act(() => publishThreadSharing('c-1', true))
    render(attach(<ConnectorSwitches conversationId="c-1" />))
    await userEvent.click(screen.getByRole('button', { name: 'Add to this chat' }))

    const entry = await screen.findByTestId('composer-connectors')
    expect(entry).toHaveAttribute('aria-disabled', 'true')
    expect(entry).toHaveTextContent('Connectors work only in a chat that you alone read.')
  })
})
