import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { toast } from 'sonner'
import { VectorMaintenance } from './vector-maintenance'
import { PlatformAccessProvider } from '@/features/platform/platform-access'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

function jsonResponse(body: unknown, ok = true, statusCode = 200) {
  return { ok, status: statusCode, json: async () => body } as Response
}

const fetchMock = vi.fn()

const trigger = () => screen.getByRole('button', { name: /reconcile the search index/i })
const confirmButton = () => screen.getByTestId('reconcile-confirm')

async function runSweep(user: ReturnType<typeof userEvent.setup>) {
  await user.click(trigger())
  await user.click(await screen.findByTestId('reconcile-confirm'))
}

describe('VectorMaintenance', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
    vi.mocked(toast.warning).mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('the sweep cannot fire without an explicit confirmation', async () => {
    const user = userEvent.setup()
    render(<VectorMaintenance />)

    await user.click(trigger())
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()

    expect(screen.getByText(/across all organizations/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByTestId('reconcile-result')).not.toBeInTheDocument()
  })

  test('confirming POSTs to the reconcile endpoint and reports the counts as data', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ organizations: 4, documents: 7, failures: [] })
    )
    const user = userEvent.setup()
    render(<VectorMaintenance />)

    await runSweep(user)

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/platform/maintenance/reconcile-vectors')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' })

    const result = await screen.findByTestId('reconcile-result')
    const rows = within(result).getAllByRole('row')
    expect(within(result).getByText('Organizations').closest('tr')).toHaveTextContent('4')
    expect(within(result).getByText(/documents declared/i).closest('tr')).toHaveTextContent('7')
    expect(rows).toHaveLength(3)

    expect(within(result).getByText(/declared 7 document\(s\) across 4 organization\(s\)/i)).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalled()

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger()).toBeEnabled()
  })

  test('organizations the run could not reconcile are named, not just counted', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        organizations: 5,
        documents: 3,
        failures: [
          { organizationId: 'org_nordbau', error: 'files: 503' },
          { organizationId: 'org_lindner', error: 'files: 500' },
        ],
      })
    )
    const user = userEvent.setup()
    render(<VectorMaintenance />)

    await runSweep(user)

    const failures = await screen.findByTestId('reconcile-failures')
    expect(
      within(failures).getByText(/2 organization\(s\) could not be reconciled/i)
    ).toBeInTheDocument()
    expect(within(failures).getByText('org_nordbau')).toBeInTheDocument()
    expect(within(failures).getByText('files: 503')).toBeInTheDocument()
    expect(within(failures).getByText('org_lindner')).toBeInTheDocument()
    expect(within(failures).getByText('files: 500')).toBeInTheDocument()
    expect(toast.warning).toHaveBeenCalled()
  })

  test('a failed request surfaces inline and leaves the action usable', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Forbidden' }, false, 403))
    const user = userEvent.setup()
    render(<VectorMaintenance />)

    await runSweep(user)

    const error = await screen.findByTestId('reconcile-error')
    expect(error).toHaveTextContent(/reconcile failed/i)
    expect(error).toHaveTextContent(/may still have run/i)
    expect(toast.error).toHaveBeenCalled()
    expect(screen.queryByTestId('reconcile-result')).not.toBeInTheDocument()

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger()).toBeEnabled()
  })

  test('leaving the page during a sweep announces no failure', async () => {
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
    )
    const user = userEvent.setup()
    const { unmount } = render(<VectorMaintenance />)
    await runSweep(user)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    unmount()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('both the action and the confirm are dead while a sweep is in flight', async () => {
    let settle: (value: Response) => void = () => {}
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          settle = resolve
        })
    )
    const user = userEvent.setup()
    render(<VectorMaintenance />)

    await runSweep(user)

    await waitFor(() => expect(confirmButton()).toHaveAttribute('aria-disabled', 'true'))
    expect(screen.getByRole('button', { name: /cancel/i })).toBeDisabled()
    expect(screen.getByTestId('reconcile-trigger')).toBeDisabled()
    expect(screen.getByTestId('reconcile-trigger')).toHaveTextContent(/reconciling/i)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    settle(
      jsonResponse({ organizations: 1, documents: 0, failures: [] })
    )

    await screen.findByTestId('reconcile-result')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('a failed run clears the previous result instead of showing it under the error', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, false, 502))
    const user = userEvent.setup()
    render(
      <VectorMaintenance
        initialResult={{ organizations: 9, documents: 12, failures: [] }}
      />
    )
    expect(screen.getByTestId('reconcile-result')).toBeInTheDocument()

    await runSweep(user)

    expect(await screen.findByTestId('reconcile-error')).toBeInTheDocument()
    expect(screen.queryByTestId('reconcile-result')).not.toBeInTheDocument()
  })

  test('read-only platform staff see the explanation but cannot start a sweep', () => {
    render(
      <PlatformAccessProvider permissions={[PLATFORM_PERMISSIONS.settingsView]}>
        <VectorMaintenance />
      </PlatformAccessProvider>
    )

    expect(screen.getByText(/what reconciling does/i)).toBeInTheDocument()
    expect(screen.getByTestId('reconcile-trigger')).toBeDisabled()
    expect(screen.getByTestId('reconcile-read-only')).toHaveTextContent(/only platform admins/i)
  })
})
