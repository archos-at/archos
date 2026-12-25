import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test-utils'

const push = vi.hoisted(() => vi.fn())
const api = vi.hoisted(() => ({
  listConnectors: vi.fn(),
  addConnector: vi.fn(),
  removeConnector: vi.fn(),
  signInToConnector: vi.fn(),
  searchDirectory: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/adapters/api/connectors-client', () => api)

import { toast } from 'sonner'
import type { ConnectorList, ConnectorView } from '@/lib/connectors/wire'
import { CONNECTOR_FIXTURES, connectorListFixture, DIRECTORY_ENTRIES, directoryFixture } from '../fixtures'
import { OfficeConnectors } from './office-connectors'

const { schedule, materials, surveying } = CONNECTOR_FIXTURES
const managed = (connector: ConnectorView): ConnectorView => ({ ...connector, mayRemove: true })
const asAdmin = (more: Partial<ConnectorList> = {}): ConnectorList =>
  connectorListFixture({ connectors: [schedule, managed(materials), managed(surveying)], ...more })

async function open(list: ConnectorList = asAdmin()): Promise<void> {
  api.listConnectors.mockResolvedValue(list)
  render(<OfficeConnectors />)
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading connectors' })).not.toBeInTheDocument())
}

const rows = (): HTMLElement[] => screen.queryAllByTestId('office-connector')
const shown = (): (string | undefined)[] => rows().map((row) => row.dataset.connectorId)

beforeEach(() => {
  vi.clearAllMocks()
  api.removeConnector.mockResolvedValue(undefined)
  api.searchDirectory.mockResolvedValue(directoryFixture())
})

describe('what the office offers everybody', () => {
  test('leaves out the connectors somebody added for themselves', async () => {
    await open()

    expect(shown()).toEqual([materials.id, surveying.id])
    expect(screen.getByRole('link', { name: 'Go to your connectors' })).toHaveAttribute('href', '/app/profile/connectors')
  })

  test('stands with what the server read, before and after a reading of its own that fails', async () => {
    api.listConnectors.mockRejectedValue(new Error('offline'))
    render(<OfficeConnectors initial={asAdmin()} />)
    expect(shown()).toEqual([materials.id, surveying.id])
    await waitFor(() => expect(api.listConnectors).toHaveBeenCalled())
    expect(shown()).toEqual([materials.id, surveying.id])
  })

  test('a member reads it and changes nothing', async () => {
    await open(connectorListFixture({ mayAddForOffice: false }))

    expect(shown()).toEqual([materials.id, surveying.id])
    expect(screen.queryByTestId('add-connector-open')).not.toBeInTheDocument()
    expect(screen.queryByTestId('office-connector-remove')).not.toBeInTheDocument()
  })

  test('without any, who manages the office is led to the services', async () => {
    await open(asAdmin({ connectors: [schedule] }))
    await userEvent.click(within(screen.getByTestId('office-connectors-empty')).getByRole('button', { name: 'Browse services' }))
    expect(await screen.findByRole('dialog', { name: 'Browse connectors' })).toBeInTheDocument()
  })

  test('without any, a member is told who can add one', async () => {
    await open(connectorListFixture({ connectors: [], mayAddForOffice: false }))

    expect(screen.getByTestId('office-connectors-empty')).toHaveTextContent('An administrator of your office can add services for everybody here.')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  test('loads again after a failure', async () => {
    api.listConnectors.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(asAdmin())
    render(<OfficeConnectors />)
    await screen.findByText('The connectors could not be loaded')
    await userEvent.click(screen.getByRole('button'))

    await waitFor(() => expect(rows()).toHaveLength(2))
  })
})

describe('adding one for everybody', () => {
  const browse = async (): Promise<void> => {
    await userEvent.click(screen.getByTestId('add-connector-open'))
    await userEvent.click(await screen.findByTestId('add-connector-browse'))
  }

  test('stays here, and offers the administrator their own sign-in', async () => {
    const added = { ...managed(materials), id: 'c-new', name: 'Planfach' }
    api.addConnector.mockResolvedValue(added)
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://planfach.example/authorize' })
    await open()
    await browse()
    await userEvent.click(await screen.findByRole('button', { name: /^Planfach/ }))
    await userEvent.click(screen.getByTestId('connector-form-responsible'))
    await userEvent.click(screen.getByTestId('connector-form-submit'))

    await waitFor(() => expect(shown()).toContain('c-new'))
    expect(api.addConnector).toHaveBeenCalledWith(expect.objectContaining({ name: 'Planfach', forOffice: true }))
    const [text, { action }] = vi.mocked(toast.success).mock.calls.at(-1) as unknown as [string, { action: { label: string; onClick: () => void } }]
    expect(text).toBe('Planfach added for everybody in the office.')
    action.onClick()
    expect(push).toHaveBeenCalledWith('/app/profile/connectors?connector=c-new')
  })

  test('a service the administrator has only for themselves can still be added for everybody', async () => {
    const [entry] = DIRECTORY_ENTRIES
    await open()
    await browse()
    const card = await screen.findByRole('button', { name: `${schedule.name} ${entry?.domain}` })
    await userEvent.click(card)

    expect(screen.getByRole('dialog', { name: 'Add connector for the office' })).toBeInTheDocument()
  })
})

describe('a service that is offered already', () => {
  test('is shown in the list once the services close', async () => {
    const [entry] = DIRECTORY_ENTRIES
    await open(asAdmin({ connectors: [managed(materials), managed({ ...surveying, url: entry?.url ?? '' })] }))
    await userEvent.click(screen.getByTestId('add-connector-open'))
    await userEvent.click(await screen.findByTestId('add-connector-browse'))
    await userEvent.click(await screen.findByRole('button', { name: /Added$/ }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(rows()[1]).toHaveFocus())
  })
})

describe('taking one away', () => {
  test('a no gives the focus back to its button', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: `Remove ${materials.name}` }))
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.getByRole('button', { name: `Remove ${materials.name}` })).toHaveFocus())
  })

  test('says that it goes for everybody, and only then removes it', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: `Remove ${materials.name}` }))
    expect(await screen.findByRole('dialog')).toHaveTextContent(/It disappears for everybody in the office\..* each person’s access stays until they end it there\./)
    expect(api.removeConnector).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('connector-remove-confirm'))

    await waitFor(() => expect(shown()).toEqual([surveying.id]))
    expect(api.removeConnector).toHaveBeenCalledWith(materials.id)
    await waitFor(() => expect(screen.getByTestId('office-connectors')).toHaveFocus())
  })

  test('keeps it where the server refused', async () => {
    api.removeConnector.mockRejectedValue(new Error('offline'))
    await open()
    await userEvent.click(screen.getByRole('button', { name: `Remove ${materials.name}` }))
    await userEvent.click(await screen.findByTestId('connector-remove-confirm'))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The connector could not be removed. Try again.'))
    expect(shown()).toEqual([materials.id, surveying.id])
  })
})
