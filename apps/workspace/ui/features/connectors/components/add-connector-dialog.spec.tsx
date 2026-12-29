import { useState } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor } from '@/test-utils'

const api = vi.hoisted(() => ({ addConnector: vi.fn(), removeConnector: vi.fn(), signInToConnector: vi.fn(), searchDirectory: vi.fn() }))
const leaveForSignIn = vi.hoisted(() => vi.fn())
vi.mock('@/adapters/api/connectors-client', () => api)
vi.mock('../lib/leave-for-sign-in', () => ({ leaveForSignIn }))

import { ApiRequestError } from '@/adapters/api/api-error'
import { CONNECTOR_FIXTURES } from '../fixtures'
import { AddConnectorDialog, type AddConnectorDialogProps } from './add-connector-dialog'

const added = { ...CONNECTOR_FIXTURES.notes, status: 'signed_out' as const, tools: [] }
const onAdded = vi.fn()
const onListChanged = vi.fn()

function open(props: Partial<AddConnectorDialogProps> = {}) {
  render(
    <AddConnectorDialog
      adding={{ isOpen: true, start: 'form', again: null, attempt: 1, open: vi.fn(), close: vi.fn() }}
      forOffice={false}
      connectors={[]}
      onAdded={onAdded}
      onListChanged={onListChanged}
      onOpenConnector={vi.fn()}
      onCloseAutoFocus={vi.fn()}
      {...props}
    />,
  )
}

const submit = (): HTMLElement => screen.getByTestId('connector-form-submit')
const fill = async (): Promise<void> => {
  await userEvent.type(screen.getByLabelText('Name'), 'Notes')
  await userEvent.type(screen.getByLabelText('Address of the MCP server'), 'notizen.example/mcp')
}
const accept = (): Promise<void> => userEvent.click(screen.getByTestId('connector-form-responsible'))

beforeEach(() => {
  vi.clearAllMocks()
  api.addConnector.mockResolvedValue(added)
  api.removeConnector.mockResolvedValue(undefined)
})

describe('adding a connector', () => {
  test('waits until the person says they are responsible for it', async () => {
    open()
    await fill()
    expect(submit()).toBeDisabled()
    await accept()

    expect(submit()).toBeEnabled()
  })

  test('goes on to the sign-in page of the service', async () => {
    open()
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await fill()
    await accept()
    await userEvent.click(submit())

    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalledWith('https://notizen.example/authorize'))
    expect(api.addConnector).toHaveBeenCalledWith({ name: 'Notes', url: 'https://notizen.example/mcp', responsibilityConfirmed: true })
  })

  test('stays as it is while the page of the service is on its way', async () => {
    open()
    leaveForSignIn.mockReturnValue(new Promise(() => {}))
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await fill()
    await accept()
    await userEvent.click(submit())
    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalled())
    await userEvent.click(submit())

    expect(api.addConnector).toHaveBeenCalledOnce()
  })

  test('shows the connector to who is still here or came back instead', async () => {
    open()
    leaveForSignIn.mockResolvedValue(undefined)
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await fill()
    await accept()
    await userEvent.click(submit())

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added))
  })

  test('is done where the service needs no sign-in', async () => {
    open()
    const ready = { ...added, status: 'signed_in' as const }
    api.signInToConnector.mockResolvedValue({ connector: ready, needs: 'none' })
    await fill()
    await accept()
    await userEvent.click(submit())

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(ready))
  })

  test('a service that wants a registered app is taken back, and the form asks for the app with everything still filled in', async () => {
    open()
    api.signInToConnector.mockResolvedValueOnce({ connector: added, needs: 'registered-app' })
    await fill()
    await accept()
    await userEvent.click(submit())

    expect(await screen.findByTestId('connector-form-note')).toHaveTextContent('This service only accepts a registered app.')
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(screen.getByLabelText('Name')).toHaveValue('Notes')
    await waitFor(() => expect(submit()).toBeDisabled())
    expect(screen.getByLabelText('Client ID')).toHaveFocus()

    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await userEvent.type(screen.getByLabelText('Client ID'), 'app-1')
    await userEvent.click(submit())
    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalledOnce())
    expect(api.addConnector).toHaveBeenLastCalledWith(expect.objectContaining({ clientId: 'app-1' }))
  })

  test('a service without a sign-in page is taken back, and the form asks for the key', async () => {
    open()
    api.signInToConnector.mockResolvedValueOnce({ connector: added, needs: 'key', signInUrl: null })
    await fill()
    await accept()
    await userEvent.click(submit())

    expect(await screen.findByTestId('connector-form-note')).toHaveTextContent('This service has no sign-in page and takes an API key.')
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(screen.getByLabelText('With an API key')).toBeChecked()
    await waitFor(() => expect(screen.getByLabelText('Your API key')).toHaveFocus())

    const ready = { ...added, status: 'signed_in' as const }
    api.signInToConnector.mockResolvedValue({ connector: ready, needs: 'none', signInUrl: null })
    await userEvent.type(screen.getByLabelText('Your API key'), 'k-1')
    await userEvent.click(submit())
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(ready))
    expect(api.addConnector).toHaveBeenLastCalledWith(expect.objectContaining({ signIn: 'key' }))
  })

  test('a sign-in page that names itself differently is no reason to register an app', async () => {
    open()
    api.signInToConnector.mockRejectedValue(new ApiRequestError('refused', 502, 'connector-issuer-mismatch'))
    await fill()
    await accept()
    await userEvent.click(submit())

    expect(await screen.findByText(/^The sign-in page of this service names another address than the service does\./)).toBeInTheDocument()
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(screen.queryByTestId('connector-form-note')).not.toBeInTheDocument()
  })

  test('a key the service refuses leaves nothing behind', async () => {
    open()
    api.signInToConnector.mockRejectedValue(new ApiRequestError('refused', 409, 'connector-signed-out'))
    await fill()
    await userEvent.click(screen.getByTestId('connector-form-advanced'))
    await userEvent.click(screen.getByLabelText('With an API key'))
    await accept()
    expect(submit()).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Your API key'), 'wrong')
    await userEvent.click(submit())

    expect(await screen.findByText('The service does not accept this key.')).toBeInTheDocument()
    expect(api.signInToConnector).toHaveBeenCalledWith(added.id, 'wrong', expect.any(AbortSignal))
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(onAdded).not.toHaveBeenCalled()
  })

  test.each([
    ['connector-address', 'This address cannot be used. It has to start with https:// and be reachable on the internet.'],
    ['connector-exists', 'There is already a connector with this address.'],
  ])('says at the address what is wrong with it: %s', async (reason, text) => {
    open()
    api.addConnector.mockRejectedValue(new ApiRequestError('refused', 400, reason))
    await fill()
    await accept()
    await userEvent.click(submit())

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.getByLabelText('Address of the MCP server')).toHaveAccessibleDescription(text)
  })

  test('a refused key is said even where its field was folded away', async () => {
    open()
    api.signInToConnector.mockRejectedValue(new ApiRequestError('refused', 409, 'connector-signed-out'))
    await fill()
    await userEvent.click(screen.getByTestId('connector-form-advanced'))
    await userEvent.click(screen.getByLabelText('With an API key'))
    await userEvent.type(screen.getByLabelText('Your API key'), 'wrong')
    await accept()
    await userEvent.click(screen.getByTestId('connector-form-advanced'))
    await userEvent.click(submit())

    expect(await screen.findByText('The service does not accept this key.')).toBeInTheDocument()
    expect(screen.getByLabelText('Your API key')).toHaveValue('wrong')
  })

  test('says that there are too many instead of asking to try again', async () => {
    open()
    api.addConnector.mockRejectedValue(new ApiRequestError('full', 409, 'connector-limit'))
    await fill()
    await accept()
    await userEvent.click(submit())

    expect(await screen.findByText('No more connectors can be added. Remove one you no longer need first.')).toBeInTheDocument()
  })

  test('looks again at what is allowed where the office stopped it in the meantime', async () => {
    open()
    api.addConnector.mockRejectedValue(new ApiRequestError('forbidden', 403))
    await fill()
    await accept()
    await userEvent.click(submit())

    await waitFor(() => expect(onListChanged).toHaveBeenCalled())
  })
})

describe('giving up while the service has not answered', () => {
  function Closing({ connectors = [] }: Partial<AddConnectorDialogProps>) {
    const [isOpen, setOpen] = useState(true)
    return (
      <AddConnectorDialog
        adding={{ isOpen, start: 'form', again: null, attempt: 1, open: vi.fn(), close: () => setOpen(false) }}
        forOffice={false}
        connectors={connectors}
        onAdded={onAdded}
        onListChanged={onListChanged}
        onOpenConnector={vi.fn()}
        onCloseAutoFocus={vi.fn()}
      />
    )
  }
  const submitAndGiveUp = async (): Promise<void> => {
    await fill()
    await accept()
    await userEvent.click(submit())
    await userEvent.click(screen.getByTestId('connector-form-cancel'))
    expect(screen.queryByTestId('add-connector')).not.toBeInTheDocument()
  }
  const wantsBrowser = { connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' }

  const untilGivenUp = (_id: string, _key: string | undefined, signal: AbortSignal): Promise<never> =>
    new Promise((_, refuse) => signal.addEventListener('abort', () => refuse(signal.reason)))

  test('closes at once and leaves nothing behind', async () => {
    api.signInToConnector.mockImplementation(untilGivenUp)
    render(<Closing />)
    await submitAndGiveUp()

    await waitFor(() => expect(api.removeConnector).toHaveBeenCalledWith(added.id))
    expect(leaveForSignIn).not.toHaveBeenCalled()
    expect(onAdded).not.toHaveBeenCalled()
  })

  test('starts no sign-in at a connector that was still being stored', async () => {
    let stored!: (connector: typeof added) => void
    api.addConnector.mockReturnValue(new Promise((resolve) => (stored = resolve)))
    render(<Closing />)
    await submitAndGiveUp()
    await act(async () => stored(added))

    await waitFor(() => expect(api.removeConnector).toHaveBeenCalledWith(added.id))
    expect(api.signInToConnector).not.toHaveBeenCalled()
  })

  test('leaves a connector that was there before', async () => {
    api.signInToConnector.mockImplementation(untilGivenUp)
    render(<Closing connectors={[added]} />)
    await submitAndGiveUp()

    await waitFor(() => expect(onListChanged).toHaveBeenCalled())
    expect(api.removeConnector).not.toHaveBeenCalled()
  })

  test('is too late once the page of the service is on its way', async () => {
    leaveForSignIn.mockReturnValue(new Promise(() => {}))
    api.signInToConnector.mockResolvedValue(wantsBrowser)
    render(<Closing />)
    await fill()
    await accept()
    await userEvent.click(submit())
    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalled())

    expect(screen.getByTestId('connector-form-cancel')).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByTestId('add-connector')).toBeInTheDocument()
  })
})

describe('giving a connector that is there another way to sign in', () => {
  const connector = { ...CONNECTOR_FIXTURES.notes, status: 'signed_out' as const }
  const addAgain = async (because: 'needsApp' | 'needsKey', field: string, value: string): Promise<void> => {
    open({ adding: { isOpen: true, start: 'form', again: { connector, because }, attempt: 1, open: vi.fn(), close: vi.fn() }, connectors: [connector] })
    api.addConnector.mockResolvedValue(connector)
    await userEvent.type(screen.getByLabelText(field), value)
    await accept()
    await userEvent.click(submit())
  }

  test.each([
    ['needsApp', 'Client ID', 'app-1', { clientId: 'app-1' }],
    ['needsKey', 'Your API key', 'k-1', { signIn: 'key' }],
  ] as const)('adds it at its address, and never takes it away first: %s', async (because, field, value, way) => {
    api.signInToConnector.mockResolvedValue({ connector, needs: 'none', signInUrl: null })
    await addAgain(because, field, value)

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(connector))
    expect(api.addConnector).toHaveBeenCalledWith({ name: connector.name, url: connector.url, ...way, responsibilityConfirmed: true })
    expect(api.removeConnector).not.toHaveBeenCalled()
  })

  test('keeps it where the service does not answer', async () => {
    api.signInToConnector.mockRejectedValue(new ApiRequestError('down', 502, 'connector-unreachable'))
    await addAgain('needsApp', 'Client ID', 'app-1')

    expect(await screen.findByText('No MCP server answers at this address.')).toBeInTheDocument()
    expect(api.removeConnector).not.toHaveBeenCalled()
  })
})

describe('leaving the directory for the form', () => {
  test('keeps the window the size it was', async () => {
    api.searchDirectory.mockReturnValue(new Promise(() => {}))
    open({ adding: { isOpen: true, start: 'store', again: null, attempt: 1, open: vi.fn(), close: vi.fn() } })
    const size = screen.getByTestId('connector-store').className
    await userEvent.click(screen.getByTestId('connector-store-own'))

    expect(screen.getByTestId('add-connector').className).toBe(size)
  })
})
