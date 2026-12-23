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

    expect(await screen.findByTestId('connector-form-note')).toBeInTheDocument()
    expect(api.removeConnector).toHaveBeenCalledWith(added.id)
    expect(onAdded).not.toHaveBeenCalled()
  })

  test('a service without a sign-in page is added as one with a key', async () => {
    openForOffice()
    api.signInToConnector.mockResolvedValueOnce({ connector: added, needs: 'key', signInUrl: null })
    await fill()
    await accept()
    await userEvent.click(submit())
    expect(await screen.findByTestId('connector-form-note')).toHaveTextContent('This service has no sign-in page and takes an API key.')
    await userEvent.click(submit())

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added))
    expect(api.addConnector).toHaveBeenLastCalledWith(expect.objectContaining({ signIn: 'key', forOffice: true }))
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
