import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ComponentProps, ReactElement } from 'react'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor, within } from '@/test-utils'

const nav = vi.hoisted(() => ({ search: '', replace: vi.fn<(href: string) => void>(), push: vi.fn<(href: string) => void>(), back: vi.fn() }))
const onePane = vi.hoisted(() => ({ value: false }))
const api = vi.hoisted(() => ({
  listConnectors: vi.fn(),
  addConnector: vi.fn(),
  removeConnector: vi.fn(),
  signInToConnector: vi.fn(),
  signOutOfConnector: vi.fn(),
  refreshConnectorTools: vi.fn(),
  changeToolSetting: vi.fn(),
  searchDirectory: vi.fn(),
}))
const leaveForSignIn = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/app/profile/connectors',
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock('next/link', () => ({
  default: ({ replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & { replace?: boolean; scroll?: boolean }) => <a {...props} />,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => onePane.value }))
vi.mock('@/adapters/api/connectors-client', () => api)
vi.mock('../lib/leave-for-sign-in', () => ({ leaveForSignIn }))

import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import type { ConnectorList, ConnectorSettingChange, ConnectorView } from '@/lib/connectors/wire'
import { CONNECTOR_FIXTURES, connectorListFixture, directoryFixture } from '../fixtures'
import { withSettings } from '../lib/tool-groups'
import { ConnectorsWindow } from './connectors-window'

const { schedule, notes, materials, surveying } = CONNECTOR_FIXTURES
const view = (): ReactElement => <ConnectorsWindow />
const onTheWay = (): Promise<void> => new Promise(() => {})
const changed = (connector: ConnectorView, { tools, setting }: ConnectorSettingChange): ConnectorView =>
  withSettings(connector, new Map(tools.map((tool) => [tool, setting])))

async function open(search = '', list: ConnectorList = connectorListFixture()) {
  nav.search = search
  api.listConnectors.mockResolvedValue(list)
  const result = render(view())
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading connectors' })).not.toBeInTheDocument())
  return result
}

const pick = async (trigger: string, setting: string): Promise<void> => {
  await userEvent.click(screen.getByTestId(trigger))
  await userEvent.click(await screen.findByTestId(`setting-${setting}`))
}

beforeEach(() => {
  vi.clearAllMocks()
  onePane.value = false
  leaveForSignIn.mockImplementation(onTheWay)
  api.changeToolSetting.mockImplementation((_id: string, change: ConnectorSettingChange) => Promise.resolve(changed(schedule, change)))
  api.removeConnector.mockResolvedValue(undefined)
  api.searchDirectory.mockResolvedValue(directoryFixture())
})

describe('the list', () => {
  test('keeps one’s own apart from the office’s and opens the first', async () => {
    await open()

    const list = within(screen.getByTestId('connector-list'))
    expect(within(list.getByRole('region', { name: 'Added by me' })).getAllByRole('link').map((link) => link.dataset.connectorId)).toEqual([schedule.id, notes.id])
    expect(within(list.getByRole('region', { name: 'From the office' })).getAllByRole('link')).toHaveLength(2)
    expect(screen.getByRole('heading', { level: 2, name: schedule.name })).toBeInTheDocument()
  })

  test('shows the picture of the service, and its first letter where it has none', async () => {
    await open()
    const entry = (id: string) => within(screen.getByTestId('connector-list')).getAllByRole('link').find((link) => link.dataset.connectorId === id)

    expect(entry(schedule.id)?.querySelector('img')).toHaveAttribute('src', schedule.icon)
    expect(entry(materials.id)?.querySelector('img')).toBeNull()
    expect(entry(materials.id)).toHaveTextContent(/^M/)
    expect(screen.getByTestId('connector-detail').querySelector('img')).toHaveAttribute('src', schedule.icon)
  })

  test('offers a search once the connectors no longer fit in sight', async () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ ...notes, id: `${notes.id.slice(0, -1)}${index}`, name: `Service ${index}` }))
    await open('', connectorListFixture({ connectors: many }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Find a connector' }), 'service 4')

    const links = within(screen.getByTestId('connector-list')).getAllByRole('link')
    expect(links.map((link) => link.dataset.connectorId)).toEqual([many[4]?.id])
  })

  test('says why nothing can be added instead of offering it', async () => {
    await open('', connectorListFixture({ mayAddOwn: false }))

    expect(screen.queryByTestId('add-connector-open')).not.toBeInTheDocument()
    expect(screen.getByTestId('connectors-not-allowed')).toHaveTextContent('Your office does not let members add connectors of their own.')
  })

  test('leads to the services where there is no connector yet', async () => {
    await open('', connectorListFixture({ connectors: [] }))
    await userEvent.click(within(screen.getByTestId('connectors-empty')).getByRole('button', { name: 'Browse services' }))

    expect(await screen.findByRole('dialog', { name: 'Browse connectors' })).toBeInTheDocument()
  })

  test('loads again after a failure', async () => {
    nav.search = ''
    api.listConnectors.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(connectorListFixture())
    render(view())
    await screen.findByText('The connectors could not be loaded')
    await userEvent.click(screen.getByRole('button'))

    expect(await screen.findByTestId('connector-list')).toBeInTheDocument()
  })
})

describe('adding one', () => {
  const add = async (way: string): Promise<void> => {
    await userEvent.click(screen.getByTestId('add-connector-open'))
    await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${way}`) }))
  }

  test('offers the services first, then the address by hand', async () => {
    await open()
    await userEvent.click(screen.getByTestId('add-connector-open'))
    const ways = await screen.findAllByRole('menuitem')
    expect(ways.map((way) => way.dataset.testid)).toEqual(['add-connector-browse', 'add-connector-own'])

    await userEvent.click(ways[1] as HTMLElement)
    expect(await screen.findByLabelText('Address of the MCP server')).toBeInTheDocument()
    expect(screen.queryByTestId('connector-form-back')).not.toBeInTheDocument()
  })

  test('a service that is there already opens in the window', async () => {
    await open(`connector=${notes.id}`)
    await add('Browse')
    await userEvent.click(await screen.findByRole('button', { name: /Added$/ }))

    expect(nav.replace).toHaveBeenCalledWith(`/app/profile/connectors?connector=${schedule.id}`, { scroll: false })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('closing gives the focus back to the button', async () => {
    await open()
    await add('Browse')
    await screen.findByRole('dialog', { name: 'Browse connectors' })
    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(screen.getByTestId('add-connector-open')).toHaveFocus())
  })
})

describe('the settings of the tools', () => {
  test('a group says which setting its tools share, and Mixed where they differ', async () => {
    await open()

    expect(screen.getByTestId('group-setting-read')).toHaveAccessibleName('Always allow: setting for the group “Read-only tools”')
    expect(screen.getByTestId('group-setting-write')).toHaveAccessibleName('Mixed: setting for the group “Write and delete tools”')
  })

  test('always allowing a tool names the chats that ask all the same', async () => {
    await open()
    await userEvent.click(screen.getByTestId('tool-setting-get_task'))

    expect(await screen.findByTestId('setting-allow')).toHaveTextContent(
      'Runs without asking you. Only a chat that has read confidential sources still asks.',
    )
  })

  test('a group without tools is not shown', async () => {
    await open(`connector=${notes.id}`)

    expect(screen.queryByTestId('connector-tools-interactive')).not.toBeInTheDocument()
    expect(screen.getByTestId('connector-tools-read')).toBeInTheDocument()
  })

  test('changing a group sets all its tools at once', async () => {
    await open()
    await pick('group-setting-write', 'ask')

    expect(api.changeToolSetting.mock.calls).toEqual([[schedule.id, { tools: ['create_task', 'move_task', 'delete_task'], setting: 'ask' }]])
    expect(screen.getByTestId('group-setting-write')).toHaveAttribute('data-setting', 'ask')
    expect(screen.getByTestId('tool-setting-delete_task')).toHaveAttribute('data-setting', 'ask')
  })

  test('changing one tool leaves the others', async () => {
    await open()
    await pick('tool-setting-get_task', 'blocked')

    expect(api.changeToolSetting.mock.calls).toEqual([[schedule.id, { tools: ['get_task'], setting: 'blocked' }]])
    expect(screen.getByTestId('tool-setting-search_tasks')).toHaveAttribute('data-setting', 'allow')
    expect(screen.getByTestId('group-setting-read')).toHaveAttribute('data-setting', 'mixed')
  })

  test('a change that was not saved goes back to what it was', async () => {
    await open()
    api.changeToolSetting.mockRejectedValue(new Error('offline'))
    await pick('group-setting-write', 'allow')

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The setting could not be saved. Try again.'))
    expect(screen.getByTestId('tool-setting-create_task')).toHaveAttribute('data-setting', 'approval')
    expect(screen.getByTestId('tool-setting-delete_task')).toHaveAttribute('data-setting', 'blocked')
  })

  const waiting = () => {
    const answers: PromiseWithResolvers<ConnectorView>[] = []
    api.changeToolSetting.mockImplementation(() => {
      const answer = Promise.withResolvers<ConnectorView>()
      answers.push(answer)
      return answer.promise
    })
    return answers
  }

  test('two quick changes that were both not saved go back to what the server has', async () => {
    await open()
    const answers = waiting()
    await pick('tool-setting-get_task', 'ask')
    await pick('tool-setting-get_task', 'blocked')
    answers[0]?.reject(new Error('offline'))
    await waitFor(() => expect(answers).toHaveLength(2))
    answers[1]?.reject(new Error('offline'))

    await waitFor(() => expect(screen.getByTestId('tool-setting-get_task')).toHaveAttribute('data-setting', 'allow'))
  })

  test('quick changes are saved one after the other, so the last one stays', async () => {
    await open()
    const answers = waiting()
    await pick('tool-setting-get_task', 'ask')
    await pick('tool-setting-get_task', 'blocked')
    expect(api.changeToolSetting).toHaveBeenCalledOnce()

    answers[0]?.resolve(changed(schedule, { tools: ['get_task'], setting: 'ask' }))
    await waitFor(() => expect(api.changeToolSetting).toHaveBeenLastCalledWith(schedule.id, { tools: ['get_task'], setting: 'blocked' }))
    expect(screen.getByTestId('tool-setting-get_task')).toHaveAttribute('data-setting', 'blocked')
  })

  test('a list that was asked for before a change does not undo it', async () => {
    await open()
    const before = Promise.withResolvers<ConnectorList>()
    api.listConnectors.mockReturnValueOnce(before.promise)
    api.listConnectors.mockResolvedValue(
      connectorListFixture({ connectors: [changed(schedule, { tools: ['get_task'], setting: 'blocked' })] }),
    )
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await pick('tool-setting-get_task', 'blocked')
    before.resolve(connectorListFixture())

    await waitFor(() => expect(screen.queryByText(notes.name)).not.toBeInTheDocument())
    expect(screen.getByTestId('tool-setting-get_task')).toHaveAttribute('data-setting', 'blocked')
  })

  test('marks what deletes or overwrites, and opens to the description', async () => {
    await open()
    const rows = screen.getAllByTestId('connector-tool')
    expect(rows.filter((row) => within(row).queryByText('Deletes or overwrites'))).toHaveLength(2)

    await userEvent.click(screen.getByRole('button', { name: /^Vorgang lesen/ }))
    expect(screen.getByText('Liest einen Vorgang mit Beginn, Ende, Gewerk und Vorgängern.')).toBeInTheDocument()
  })
})

describe('one connector', () => {
  test('one’s own says who is responsible, the office’s says who added it', async () => {
    const { unmount } = await open(`connector=${schedule.id}`)
    expect(screen.getByTestId('connector-origin')).toHaveTextContent(/^You added this connector and are responsible for it\. .* has not checked it\.$/)
    unmount()

    await open(`connector=${materials.id}`)
    expect(screen.getByTestId('connector-origin')).toHaveTextContent('Your office added this connector')
  })

  test('a paused one says why and offers no sign-in', async () => {
    const paused: ConnectorView = { ...notes, paused: true }
    await open(`connector=${notes.id}`, connectorListFixture({ connectors: [paused] }))

    expect(screen.getByTestId('connector-paused')).toHaveTextContent('Your office does not let members use connectors of their own')
    expect(screen.queryByTestId('connector-sign-in')).not.toBeInTheDocument()
    expect(screen.getByTestId('group-setting-read')).toBeEnabled()
  })

  test('signing in goes to the page of the service', async () => {
    await open(`connector=${notes.id}`)
    api.signInToConnector.mockResolvedValue({ connector: notes, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await userEvent.click(screen.getByTestId('connector-sign-in'))

    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalledWith('https://notizen.example/authorize'))
  })

  test('the sign-in stays pressed while the page of the service is on its way', async () => {
    await open(`connector=${notes.id}`)
    api.signInToConnector.mockResolvedValue({ connector: notes, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await userEvent.click(screen.getByTestId('connector-sign-in'))
    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalled())
    await userEvent.click(screen.getByTestId('connector-sign-in'))

    expect(api.signInToConnector).toHaveBeenCalledOnce()
  })

  test('a service with a key asks for it and shows its tools once it is right', async () => {
    await open(`connector=${materials.id}`)
    api.signInToConnector.mockResolvedValue({ connector: { ...materials, status: 'signed_in', tools: notes.tools }, needs: 'none' })
    await userEvent.click(screen.getByTestId('connector-sign-in'))
    await userEvent.type(await screen.findByLabelText('API key'), 'k-123')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByTestId('connector-tools-read')).toBeInTheDocument()
    expect(api.signInToConnector).toHaveBeenCalledWith(materials.id, 'k-123')
    await waitFor(() => expect(screen.getByTestId('connectors-window')).toHaveFocus())
  })

  test('one that is gone by now is removed all the same', async () => {
    api.removeConnector.mockRejectedValue(new ApiRequestError('gone', 404))
    await open(`connector=${schedule.id}`)
    await userEvent.click(screen.getByTestId('connector-more'))
    await userEvent.click(await screen.findByTestId('connector-remove'))
    await userEvent.click(await screen.findByTestId('connector-remove-confirm'))

    await waitFor(() => expect(screen.queryByText(schedule.url)).not.toBeInTheDocument())
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('one the office paused in the meantime says so instead of asking to try again', async () => {
    await open(`connector=${notes.id}`)
    api.listConnectors.mockResolvedValue(connectorListFixture({ connectors: [{ ...notes, paused: true }] }))
    api.signInToConnector.mockRejectedValue(new ApiRequestError('paused', 403, 'connector-paused'))
    await userEvent.click(screen.getByTestId('connector-sign-in'))

    expect(await screen.findByTestId('connector-paused')).toBeInTheDocument()
    expect(screen.queryByTestId('connector-problem')).not.toBeInTheDocument()
  })

  test('one that was removed in the meantime leaves the list, with a word about it', async () => {
    await open(`connector=${materials.id}`)
    api.listConnectors.mockResolvedValue(connectorListFixture({ connectors: [schedule] }))
    api.signInToConnector.mockRejectedValue(new ApiRequestError('gone', 404))
    await userEvent.click(screen.getByTestId('connector-sign-in'))
    await userEvent.type(await screen.findByLabelText('API key'), 'k-123{Enter}')

    await waitFor(() => expect(screen.queryByText(materials.url)).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith(`${materials.name} has been removed in the meantime.`)
  })

  test('is removed only after a second yes', async () => {
    await open(`connector=${schedule.id}`)
    await userEvent.click(screen.getByTestId('connector-more'))
    await userEvent.click(await screen.findByTestId('connector-remove'))
    expect(api.removeConnector).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByTestId('connector-remove-confirm'))

    await waitFor(() => expect(api.removeConnector).toHaveBeenCalledWith(schedule.id))
    await waitFor(() => expect(screen.queryByText(schedule.url)).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('connectors-window')).toHaveFocus())
  })

  test('the office’s is not removed here, not even by who manages it: that is a link to the office', async () => {
    const managed: ConnectorView = { ...surveying, mayRemove: true }
    const { unmount } = await open(`connector=${surveying.id}`, connectorListFixture({ connectors: [managed] }))
    await userEvent.click(screen.getByTestId('connector-more'))

    expect(await screen.findByTestId('connector-refresh')).toBeInTheDocument()
    expect(screen.queryByTestId('connector-remove')).not.toBeInTheDocument()
    expect(screen.getByTestId('connector-office-manage')).toHaveAttribute('href', '/app/organization/connectors')
    unmount()

    await open(`connector=${surveying.id}`)
    expect(screen.queryByTestId('connector-office-manage')).not.toBeInTheDocument()
  })

  test.each([
    ['registered-app', 'An administrator of your office has to add the connector again with a client ID.'],
    ['key', 'An administrator of your office has to add the connector again and choose “With an API key”.'],
  ])('one of the office that needs another sign-in leads to who manages the office, not to the form: %s', async (needs, text) => {
    await open(`connector=${surveying.id}`, connectorListFixture({ connectors: [{ ...surveying, status: 'signed_out', mayRemove: true }] }))
    api.signInToConnector.mockResolvedValue({ connector: { ...surveying, status: 'signed_out' }, needs, signInUrl: null })
    await userEvent.click(screen.getByTestId('connector-sign-in'))

    expect(await screen.findByTestId('connector-problem')).toHaveTextContent(text)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test.each([
    ['registered-app', 'With a registered app'],
    ['key', 'With an API key'],
  ])('one’s own that needs another sign-in is added again with it: %s', async (needs, way) => {
    await open(`connector=${notes.id}`)
    api.signInToConnector.mockResolvedValue({ connector: notes, needs, signInUrl: null })
    await userEvent.click(screen.getByTestId('connector-sign-in'))

    expect(await screen.findByTestId('connector-form-note')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue(notes.name)
    expect(screen.getByLabelText(way)).toBeChecked()
  })

  test('says that the sign-in page names itself differently', async () => {
    await open(`connector=${notes.id}`)
    api.signInToConnector.mockRejectedValue(new ApiRequestError('refused', 502, 'connector-issuer-mismatch'))
    await userEvent.click(screen.getByTestId('connector-sign-in'))

    expect(await screen.findByTestId('connector-problem')).toHaveTextContent(`The sign-in page of ${notes.name} names another address than the service does.`)
  })
})

describe('coming back from the sign-in', () => {
  test('says it worked and opens the connector', async () => {
    await open(`connected=${schedule.id}`)

    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/app/profile/connectors?connector=${schedule.id}`, { scroll: false }))
    expect(toast.success).toHaveBeenCalledWith(`Signed in to ${schedule.name}.`, expect.anything())
  })

  test('says beside the connector why it did not work', async () => {
    await open(`problem=declined&connector=${notes.id}`)

    expect(await screen.findByTestId('connector-problem')).toHaveTextContent(`You ended the sign-in to ${notes.name} before it was done.`)
    expect(screen.getByTestId('connector-sign-in')).toBeInTheDocument()
  })

  test('a sign-in without the list of tools is not a failed one, and the tools can be read again', async () => {
    const unread: ConnectorView = { ...notes, status: 'signed_in', toolsReadAt: null, tools: [] }
    const { rerender } = await open(`problem=unread&connector=${notes.id}`, connectorListFixture({ connectors: [unread] }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/app/profile/connectors?connector=${notes.id}`, { scroll: false }))
    nav.search = `connector=${notes.id}`
    rerender(view())
    api.refreshConnectorTools.mockResolvedValue({ ...unread, toolsReadAt: '2026-12-23T10:00:00.000Z', tools: notes.tools })

    expect(await screen.findByTestId('connector-unread')).toHaveTextContent(`You are signed in to ${notes.name}, but its list of tools did not arrive.`)
    expect(screen.queryByTestId('connector-problem')).not.toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('connector-tools-reload'))

    expect(await screen.findByTestId('connector-tools-read')).toBeInTheDocument()
    expect(screen.queryByTestId('connector-unread')).not.toBeInTheDocument()
  })

  test('a registered app the service refused can be corrected at once', async () => {
    await open(`problem=app-refused&connector=${notes.id}`)

    expect(await screen.findByTestId('connector-form-note')).toHaveTextContent('Check the client ID and the secret.')
    expect(screen.getByLabelText('Client ID')).toBeInTheDocument()
  })

  test('a registered app of the office is for who manages the office to correct', async () => {
    await open(`problem=app-refused&connector=${surveying.id}`, connectorListFixture({ connectors: [{ ...surveying, status: 'signed_out' }] }))

    expect(await screen.findByTestId('connector-problem')).toHaveTextContent('An administrator of your office has to add the connector again with the right client ID and secret.')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('a sign-in that took too long names no connector', async () => {
    await open('problem=lapsed')

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The sign-in took too long. Start it again.', expect.anything()))
    expect(nav.replace).toHaveBeenCalledWith('/app/profile/connectors', { scroll: false })
  })

  test('any other failure without a connector is not said to have taken too long', async () => {
    await open('problem=failed')

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The sign-in did not work. Try again.', expect.anything()))
  })
})

describe('where only one pane fits', () => {
  test('starts with the list, then shows the connector with a way back', async () => {
    onePane.value = true
    const { rerender } = await open()
    expect(screen.queryByTestId('connector-detail')).not.toBeInTheDocument()

    nav.search = `connector=${schedule.id}`
    rerender(view())
    expect(screen.getByTestId('connector-detail')).toBeInTheDocument()
    expect(screen.getByTestId('connectors-back')).toHaveFocus()

    await userEvent.click(screen.getByTestId('connectors-back'))
    expect(nav.back).toHaveBeenCalledOnce()
    nav.search = ''
    rerender(view())
    expect(within(screen.getByTestId('connector-list')).getByRole('link', { name: new RegExp(schedule.name) })).toHaveFocus()
  })

  test('a link straight to a connector goes back to the list, not to the page before', async () => {
    onePane.value = true
    await open(`connector=${schedule.id}`)
    await userEvent.click(screen.getByTestId('connectors-back'))

    expect(nav.back).not.toHaveBeenCalled()
    expect(nav.replace).toHaveBeenCalledWith('/app/profile/connectors', { scroll: false })
  })

  test('one opened from the services leaves the list behind it', async () => {
    onePane.value = true
    await open()
    await userEvent.click(screen.getByTestId('add-connector-open'))
    await userEvent.click(await screen.findByTestId('add-connector-browse'))
    await userEvent.click(await screen.findByRole('button', { name: /Added$/ }))

    expect(nav.push).toHaveBeenCalledWith(`/app/profile/connectors?connector=${schedule.id}`, { scroll: false })
    expect(nav.replace).not.toHaveBeenCalled()
  })

  test('a connector that took the place of another one keeps the way back of that one', async () => {
    onePane.value = true
    const { rerender } = await open(`connector=${schedule.id}`)
    nav.search = `connector=${notes.id}`
    rerender(view())
    await userEvent.click(screen.getByTestId('connectors-back'))

    expect(nav.back).not.toHaveBeenCalled()
    expect(nav.replace).toHaveBeenCalledWith('/app/profile/connectors', { scroll: false })
  })
})
