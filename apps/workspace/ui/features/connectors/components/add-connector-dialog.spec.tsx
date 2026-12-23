import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, waitFor } from '@/test-utils'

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

    expect(await screen.findByTestId('connector-form-app-note')).toHaveTextContent('This service only accepts a registered app.')
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(screen.getByLabelText('Name')).toHaveValue('Notes')
    await waitFor(() => expect(submit()).toBeDisabled())

    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await userEvent.type(screen.getByLabelText('Client ID'), 'app-1')
    await userEvent.click(submit())
    await waitFor(() => expect(leaveForSignIn).toHaveBeenCalledOnce())
    expect(api.addConnector).toHaveBeenLastCalledWith(expect.objectContaining({ clientId: 'app-1' }))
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
    expect(api.signInToConnector).toHaveBeenCalledWith(added.id, 'wrong')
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

describe('giving a connector that is there a registered app', () => {
  const again = { ...CONNECTOR_FIXTURES.notes, status: 'signed_out' as const }
  const openAgain = async (): Promise<void> => {
    open({ adding: { isOpen: true, start: 'form', again, attempt: 1, open: vi.fn(), close: vi.fn() }, connectors: [again] })
    api.addConnector.mockResolvedValue(again)
    await userEvent.type(screen.getByLabelText('Client ID'), 'app-1')
    await accept()
    await userEvent.click(submit())
  }

  test('adds the app to it at its address, and never takes it away first', async () => {
    api.signInToConnector.mockResolvedValue({ connector: again, needs: 'none' })
    await openAgain()

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(again))
    expect(api.addConnector).toHaveBeenCalledWith({ name: again.name, url: again.url, clientId: 'app-1', responsibilityConfirmed: true })
    expect(api.removeConnector).not.toHaveBeenCalled()
  })

  test('keeps it where the service does not answer', async () => {
    api.signInToConnector.mockRejectedValue(new ApiRequestError('down', 502, 'connector-unreachable'))
    await openAgain()

    expect(await screen.findByText('No MCP server answers at this address.')).toBeInTheDocument()
    expect(api.removeConnector).not.toHaveBeenCalled()
  })
})

describe('for the office', () => {
  const openForOffice = (): void => open({ forOffice: true })

  test('says for whom it is and names the office as responsible', () => {
    open()
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/^Only you use it\./)
    expect(screen.getByText(/^This is my own connector\./)).toBeInTheDocument()
    cleanup()

    openForOffice()
    expect(screen.getByRole('dialog', { name: 'Add connector for the office' })).toHaveAccessibleDescription(
      'Everybody in the office sees it and signs in with their own account.',
    )
    expect(screen.getByText(/^The office is responsible for this connector/)).toBeInTheDocument()
  })

  test('checks that the service lets people sign in, but does not take the administrator there', async () => {
    openForOffice()
    api.signInToConnector.mockResolvedValue({ connector: added, needs: 'browser', signInUrl: 'https://notizen.example/authorize' })
    await fill()
    await accept()
    await userEvent.click(submit())

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added))
    expect(api.addConnector).toHaveBeenCalledWith({ name: 'Notes', url: 'https://notizen.example/mcp', forOffice: true, responsibilityConfirmed: true })
    expect(leaveForSignIn).not.toHaveBeenCalled()
  })

  test('a service that wants a registered app is not left for the members to find out', async () => {
    openForOffice()
    api.signInToConnector.mockResolvedValueOnce({ connector: added, needs: 'registered-app' })
    await fill()
    await accept()
    await userEvent.click(submit())

    expect(await screen.findByTestId('connector-form-app-note')).toBeInTheDocument()
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(onAdded).not.toHaveBeenCalled()
  })

  test('asks for nobody’s API key: everybody enters their own later', async () => {
    openForOffice()
    await fill()
    await userEvent.click(screen.getByTestId('connector-form-advanced'))
    await userEvent.click(screen.getByLabelText('With an API key'))
    await accept()
    expect(screen.queryByLabelText('Your API key')).not.toBeInTheDocument()
    await userEvent.click(submit())

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added))
    expect(api.addConnector).toHaveBeenCalledWith(expect.objectContaining({ signIn: 'key', forOffice: true }))
    expect(api.signInToConnector).not.toHaveBeenCalled()
  })
})
