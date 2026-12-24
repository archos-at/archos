import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'

const api = vi.hoisted(() => ({ addConnector: vi.fn(), removeConnector: vi.fn(), signInToConnector: vi.fn(), searchDirectory: vi.fn() }))
const leaveForSignIn = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/connectors-client', () => api)
vi.mock('../lib/leave-for-sign-in', () => ({ leaveForSignIn }))

import type { ConnectorDirectory, ConnectorView, DirectoryEntry } from '@/lib/connectors/wire'
import { CONNECTOR_FIXTURES, CONNECTOR_IDS, DIRECTORY_ENTRIES, directoryFixture } from '../fixtures'
import { AddConnectorDialog } from './add-connector-dialog'

const [schedule, drawings, costs, meetings] = DIRECTORY_ENTRIES as readonly [DirectoryEntry, DirectoryEntry, DirectoryEntry, DirectoryEntry]
const onAdded = vi.fn()
const onOpenConnector = vi.fn()

const answers = (byQuery: Record<string, ConnectorDirectory>): void => {
  api.searchDirectory.mockImplementation(async ({ query = '' }: { query?: string }) => byQuery[query] ?? directoryFixture({ entries: [] }))
}

function open(connectors: ConnectorView[] = Object.values(CONNECTOR_FIXTURES)): void {
  render(
    <AddConnectorDialog
      adding={{ isOpen: true, start: 'store', again: null, attempt: 1, open: vi.fn(), close: vi.fn() }}
      forOffice={false}
      connectors={connectors}
      onAdded={onAdded}
      onListChanged={vi.fn()}
      onOpenConnector={onOpenConnector}
      onCloseAutoFocus={vi.fn()}
    />,
  )
}

const cards = (): HTMLElement[] => screen.queryAllByTestId('directory-entry')
const shownIds = (): (string | undefined)[] => cards().map((card) => card.dataset.directoryEntry)
const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Find a service' })
const announced = (): HTMLElement => screen.getByTestId('connector-store-count')

beforeEach(() => {
  vi.clearAllMocks()
  answers({ '': directoryFixture(), plan: directoryFixture({ entries: [drawings] }) })
})

describe('browsing', () => {
  test('starts in the search field, with the best known services', async () => {
    open()

    await waitFor(() => expect(cards()).toHaveLength(DIRECTORY_ENTRIES.length))
    expect(field()).toHaveFocus()
    expect(api.searchDirectory).toHaveBeenCalledWith({ query: '' }, expect.any(AbortSignal))
    expect(announced()).toHaveTextContent(`Showing ${DIRECTORY_ENTRIES.length} services`)
  })

  test('a card names the domain beside the publisher’s own title', async () => {
    open()

    const card = await screen.findByRole('button', { name: `${drawings.title} ${drawings.domain}` })
    expect(card).toHaveAccessibleDescription(drawings.description)
    expect(card.querySelector('img')).toHaveAttribute('src', drawings.icon)
  })

  test('says where the entries come from and that nobody checked them', async () => {
    open()

    const source = await screen.findByTestId('connector-store-source')
    expect(source).toHaveTextContent(/official MCP registry\. .* has not checked these services\./)
    expect(within(source).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://majestic.com/reports/majestic-million',
      'https://creativecommons.org/licenses/by/3.0/',
    ])
  })

  test('one of the office is marked for a member too, who sees only the start of its address', async () => {
    answers({ '': directoryFixture({ entries: [{ ...schedule, connectorId: CONNECTOR_IDS.surveying }] }) })
    open([{ ...CONNECTOR_FIXTURES.surveying, url: new URL(schedule.url).origin }])

    await userEvent.click(await screen.findByRole('button', { name: `${schedule.title} ${schedule.domain} Added` }))
    expect(onOpenConnector).toHaveBeenCalledWith(CONNECTOR_IDS.surveying)
  })

  test('one the person has already is marked and opens instead of being added again', async () => {
    open()

    const card = await screen.findByRole('button', { name: `${schedule.title} ${schedule.domain} Added` })
    await userEvent.click(card)
    expect(onOpenConnector).toHaveBeenCalledWith(CONNECTOR_IDS.schedule)
    expect(screen.queryByTestId('connector-form-submit')).not.toBeInTheDocument()
  })
})

describe('searching', () => {
  test('waits for a pause in the typing and asks once', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    await userEvent.type(field(), ' plan ')

    await waitFor(() => expect(shownIds()).toEqual([drawings.id]))
    expect(api.searchDirectory.mock.calls.map(([query]) => query)).toEqual([{ query: '' }, { query: 'plan' }])
    expect(announced()).toHaveTextContent('Showing 1 service for “plan”')
  })

  test('keeps the old results in sight until the new ones are there', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    const { promise, resolve } = Promise.withResolvers<ConnectorDirectory>()
    api.searchDirectory.mockReturnValue(promise)
    await userEvent.type(field(), 'plan')
    await waitFor(() => expect(api.searchDirectory).toHaveBeenCalledTimes(2))

    expect(cards()).toHaveLength(DIRECTORY_ENTRIES.length)
    expect(announced()).toBeEmptyDOMElement()
    resolve(directoryFixture({ entries: [drawings] }))
    await waitFor(() => expect(shownIds()).toEqual([drawings.id]))
  })

  test('a late answer to an older search does not replace the newer one', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    const older = Promise.withResolvers<ConnectorDirectory>()
    api.searchDirectory.mockImplementation(({ query }: { query: string }) =>
      query === 'pl' ? older.promise : Promise.resolve(directoryFixture({ entries: [drawings] })),
    )
    await userEvent.type(field(), 'pl')
    await waitFor(() => expect(api.searchDirectory).toHaveBeenLastCalledWith({ query: 'pl' }, expect.anything()))
    await userEvent.type(field(), 'an')
    await waitFor(() => expect(shownIds()).toEqual([drawings.id]))

    older.resolve(directoryFixture({ entries: [costs] }))
    await older.promise
    expect(shownIds()).toEqual([drawings.id])
  })

  test('nothing found leads to the address by hand', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    await userEvent.type(field(), 'dentist')

    expect(await screen.findByTestId('connector-store-none')).toHaveTextContent('Nothing found for “dentist”')
    expect(announced()).toHaveTextContent('Nothing found for “dentist”')
    await userEvent.click(screen.getByTestId('connector-store-by-hand'))
    expect(screen.getByLabelText('Address of the MCP server')).toHaveValue('')
  })

  test('says that the list has not been read yet and offers the address by hand', async () => {
    answers({ '': directoryFixture({ entries: [], readAt: null }) })
    open()

    expect(await screen.findByTestId('connector-store-unread')).toHaveTextContent('has not read the public directory yet')
    expect(screen.getByTestId('connector-store-by-hand')).toBeEnabled()
  })

  test('tries again after a failure', async () => {
    api.searchDirectory.mockRejectedValueOnce(new Error('offline'))
    open()
    await screen.findByText('The services could not be loaded')
    await userEvent.click(screen.getByRole('button', { name: /again/i }))

    await waitFor(() => expect(cards()).toHaveLength(DIRECTORY_ENTRIES.length))
  })
})

describe('an address of one’s own', () => {
  const own = (): HTMLElement => screen.getByTestId('connector-store-own')
  const addressField = (): HTMLElement => screen.getByLabelText('Address of the MCP server')

  test.each<[string, () => void]>([
    ['while the services load', () => api.searchDirectory.mockReturnValue(new Promise(() => {}))],
    ['where they could not be loaded', () => api.searchDirectory.mockRejectedValue(new Error('offline'))],
    ['where they have not been read yet', () => answers({ '': directoryFixture({ entries: [], readAt: null }) })],
    ['beside the services', () => undefined],
  ])('can be added %s', async (_, given) => {
    given()
    open()
    await waitFor(() => expect(api.searchDirectory).toHaveBeenCalled())
    await userEvent.click(own())

    expect(addressField()).toHaveValue('')
  })

  test.each([
    ['mcp.office.example', 'https://mcp.office.example/'],
    ['plan', ''],
  ])('starts with a host that was searched for: %j', async (typed, address) => {
    open()
    await userEvent.click(field())
    await userEvent.paste(typed)
    await userEvent.click(own())

    expect(addressField()).toHaveValue(address)
  })

  test('the way back leads to the services as they were, without asking again', async () => {
    api.searchDirectory
      .mockResolvedValueOnce(directoryFixture({ entries: [schedule], more: true }))
      .mockResolvedValueOnce(directoryFixture({ entries: [costs] }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(shownIds()).toEqual([schedule.id, costs.id]))
    await userEvent.click(own())
    await userEvent.click(screen.getByTestId('connector-form-back'))

    expect(shownIds()).toEqual([schedule.id, costs.id])
    expect(own()).toHaveFocus()
    expect(api.searchDirectory).toHaveBeenCalledTimes(2)
  })

  test('typed into the search it is offered first, and the services of its host come below it', async () => {
    answers({ '': directoryFixture(), 'mcp.office.example': directoryFixture({ entries: [drawings, costs], more: true }) })
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    await userEvent.click(field())
    await userEvent.paste('mcp.office.example/mcp')

    const offer = screen.getByRole('button', { name: 'Add this address https://mcp.office.example/mcp' })
    expect(announced()).toHaveTextContent(/^Add this address: https:\/\/mcp\.office\.example\/mcp$/)
    expect(cards()).toHaveLength(0)
    await userEvent.keyboard('{ArrowDown}')
    expect(offer).toHaveFocus()
    await waitFor(() => expect(shownIds()).toEqual([drawings.id, costs.id]))
    expect(offer.compareDocumentPosition(cards()[0] as HTMLElement)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(announced()).toHaveTextContent('Add this address: https://mcp.office.example/mcp. Showing 2 services for “mcp.office.example”')
    expect(screen.getByTestId('connector-store-source')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled()

    await userEvent.keyboard('{Enter}')
    expect(addressField()).toHaveValue('https://mcp.office.example/mcp')
    expect(screen.getByLabelText('Name')).toHaveFocus()
    await userEvent.click(screen.getByTestId('connector-form-back'))
    expect(field()).toHaveValue('mcp.office.example/mcp')
    expect(screen.getByTestId('connector-store-address')).toHaveFocus()
  })

  test.each<[string, () => void]>([
    ['while the services load', () => api.searchDirectory.mockReturnValue(new Promise(() => {}))],
    ['where they could not be loaded', () => api.searchDirectory.mockRejectedValue(new Error('offline'))],
    ['where none fits', () => answers({})],
    ['where they have not been read yet', () => answers({ 'mcp.office.example': directoryFixture({ entries: [], readAt: null }) })],
  ])('stands alone %s', async (_, given) => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    given()
    await userEvent.click(field())
    await userEvent.paste('mcp.office.example/mcp')
    await waitFor(() => expect(api.searchDirectory).toHaveBeenCalledTimes(2))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(announced()).toHaveTextContent(/^Add this address: https:\/\/mcp\.office\.example\/mcp$/)
    expect(screen.getByTestId('connector-store-address')).toBeEnabled()
    expect(cards()).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByTestId('connector-store-source')).not.toBeInTheDocument()
  })

  test('is not told to the directory beyond its host, as keys can stand in the rest', async () => {
    open()
    await userEvent.click(field())
    await userEvent.paste('https://me:secret@mcp.office.example:8443/secret/mcp?key=secret#secret')

    await waitFor(() => expect(api.searchDirectory).toHaveBeenCalledTimes(2))
    expect(api.searchDirectory).toHaveBeenLastCalledWith({ query: 'mcp.office.example' }, expect.any(AbortSignal))
    expect(JSON.stringify(api.searchDirectory.mock.calls)).not.toContain('secret')
  })

  test('keeps its place above more services, of which the first new one has the focus', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    api.searchDirectory
      .mockResolvedValueOnce(directoryFixture({ entries: [schedule], more: true }))
      .mockResolvedValueOnce(directoryFixture({ entries: [costs, drawings] }))
    await userEvent.click(field())
    await userEvent.paste('mcp.office.example/mcp')
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))

    await waitFor(() => expect(shownIds()).toEqual([schedule.id, costs.id, drawings.id]))
    expect(cards()[1]).toHaveFocus()
  })

  test('is taken whole, however long, and Enter in the search is enough', async () => {
    const address = `https://mcp.office.example/${'a'.repeat(120)}`
    open()
    await userEvent.click(field())
    await userEvent.paste(address)
    await userEvent.keyboard('{Enter}')

    expect(addressField()).toHaveValue(address)
  })

  test('a name typed after it is searched for again', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    await userEvent.click(field())
    await userEvent.paste('mcp.office.example/mcp')
    await userEvent.clear(field())
    await userEvent.paste('plan')

    await waitFor(() => expect(shownIds()).toEqual([drawings.id]))
    expect(screen.queryByTestId('connector-store-address')).not.toBeInTheDocument()
  })
})

describe('more services', () => {
  test('come after the ones in sight, none of them twice, and the first new one has the focus', async () => {
    api.searchDirectory
      .mockResolvedValueOnce(directoryFixture({ entries: [schedule, drawings], more: true }))
      .mockResolvedValueOnce(directoryFixture({ entries: [drawings, costs] }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))

    await waitFor(() => expect(shownIds()).toEqual([schedule.id, drawings.id, costs.id]))
    expect(api.searchDirectory).toHaveBeenLastCalledWith({ query: '', offset: 2 })
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    expect(cards()[2]).toHaveFocus()
  })

  test('that arrive after another search are left out', async () => {
    const page = Promise.withResolvers<ConnectorDirectory>()
    api.searchDirectory.mockImplementation(({ query, offset }: { query: string; offset?: number }) => {
      if (offset) return page.promise
      return Promise.resolve(directoryFixture(query ? { entries: [drawings] } : { entries: [schedule], more: true }))
    })
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await userEvent.type(field(), 'plan')
    await waitFor(() => expect(shownIds()).toEqual([drawings.id]))

    page.resolve(directoryFixture({ entries: [costs] }))
    await page.promise
    expect(shownIds()).toEqual([drawings.id])
  })

  test('that could not be loaded keep the ones in sight and can be asked for again', async () => {
    api.searchDirectory
      .mockResolvedValueOnce(directoryFixture({ entries: [schedule], more: true }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(directoryFixture({ entries: [costs] }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await screen.findByText('More services could not be loaded.')
    expect(shownIds()).toEqual([schedule.id])
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))

    await waitFor(() => expect(shownIds()).toEqual([schedule.id, costs.id]))
  })
})

describe('with the keyboard', () => {
  const place = (card: HTMLElement, left: number, top: number): void => {
    card.getBoundingClientRect = () => new DOMRect(left, top, 100, 50)
  }

  test('the arrows go from the field to the cards, between them and back', async () => {
    answers({ '': directoryFixture({ entries: [schedule, drawings, costs, meetings] }) })
    open()
    await waitFor(() => expect(cards()).toHaveLength(4))
    cards().forEach((card, index) => place(card, (index % 2) * 110, Math.floor(index / 2) * 60))

    await userEvent.keyboard('{ArrowDown}')
    expect(cards()[0]).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}{ArrowDown}')
    expect(cards()[3]).toHaveFocus()
    expect(fireEvent.keyDown(cards()[3] as HTMLElement, { key: 'ArrowDown' })).toBe(true)
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    expect(field()).toHaveFocus()
  })
})

describe('adding one from the store', () => {
  const choose = async (entry: DirectoryEntry): Promise<void> => {
    open()
    await userEvent.click(await screen.findByRole('button', { name: `${entry.title} ${entry.domain}` }))
  }
  const added = { ...CONNECTOR_FIXTURES.notes, status: 'signed_out' as const }

  test('the address is fixed, the name can be changed, and the person still takes responsibility', async () => {
    api.addConnector.mockResolvedValue(added)
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://planfach.example/authorize' })
    await choose(drawings)

    expect(screen.getByLabelText('Name')).toHaveFocus()
    expect(screen.getByLabelText('Name')).toHaveValue(drawings.title)
    expect(screen.queryByLabelText('Address of the MCP server')).not.toBeInTheDocument()
    expect(screen.getByTestId('connector-form-entry')).toHaveTextContent(`${drawings.domain}Address of the MCP server: ${drawings.url}`)
    expect(screen.getByTestId('connector-form-submit')).toBeDisabled()

    await userEvent.type(screen.getByLabelText('Name'), ' 2')
    await userEvent.click(screen.getByTestId('connector-form-responsible'))
    await userEvent.click(screen.getByTestId('connector-form-submit'))
    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalledWith('https://planfach.example/authorize'))
    expect(api.addConnector).toHaveBeenCalledWith({ name: `${drawings.title} 2`, url: drawings.url, responsibilityConfirmed: true })
  })

  test('a service that signs people in with a key asks for it at once', async () => {
    api.addConnector.mockResolvedValue(added)
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'none' })
    await choose(costs)
    await userEvent.click(screen.getByTestId('connector-form-responsible'))
    expect(screen.getByTestId('connector-form-submit')).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Your API key'), 'k-1')
    await userEvent.click(screen.getByTestId('connector-form-submit'))

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added))
    expect(api.addConnector).toHaveBeenCalledWith(expect.objectContaining({ url: costs.url, signIn: 'key' }))
    expect(api.signInToConnector).toHaveBeenCalledWith(added.id, 'k-1', expect.any(AbortSignal))
  })

  test('the way back leads to the same search', async () => {
    open()
    await waitFor(() => expect(cards()).not.toHaveLength(0))
    await userEvent.type(field(), 'plan')
    await waitFor(() => expect(shownIds()).toEqual([drawings.id]))
    await userEvent.click(cards()[0] as HTMLElement)
    await userEvent.click(screen.getByTestId('connector-form-back'))

    expect(field()).toHaveValue('plan')
    expect(shownIds()).toEqual([drawings.id])
    expect(cards()[0]).toHaveFocus()
  })

  test('what was typed for a service is still there after a look at the others', async () => {
    await choose(costs)
    await userEvent.type(screen.getByLabelText('Name'), ' 2')
    await userEvent.type(screen.getByLabelText('Your API key'), 'k-1')
    await userEvent.click(screen.getByTestId('connector-form-back'))
    await userEvent.click(screen.getByRole('button', { name: `${costs.title} ${costs.domain}` }))

    expect(screen.getByLabelText('Name')).toHaveValue(`${costs.title} 2`)
    expect(screen.getByLabelText('Your API key')).toHaveValue('k-1')
  })

  test('another service starts with its own name and no key', async () => {
    await choose(costs)
    await userEvent.type(screen.getByLabelText('Your API key'), 'k-1')
    await userEvent.click(screen.getByTestId('connector-form-back'))
    await userEvent.click(screen.getByRole('button', { name: `${drawings.title} ${drawings.domain}` }))

    expect(screen.getByLabelText('Name')).toHaveValue(drawings.title)
    expect(screen.queryByLabelText('Your API key')).not.toBeInTheDocument()
  })
})
