import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { PlatformAccessProvider } from '@/features/platform/platform-access'
import type { HandoversView } from '@/lib/agent-api/handover-wire'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { HandoverCard } from './handover-card'

const view = (handedOver: boolean): HandoversView => ({
  handovers: [
    { act: 'fleet_settings', handedOver, since: handedOver ? '2026-12-27T14:30:00.000Z' : null },
    { act: 'knowledge_publish', handedOver: false, since: null },
    { act: 'knowledge_approve', handedOver: false, since: null },
  ],
})

const fetchMock = vi.fn()
const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('HandoverCard', () => {
  test('starts off, and hands over only after the person confirmed what it means', async () => {
    fetchMock.mockImplementation(async (_url, init) => Response.json(view(init?.method === 'PUT')))
    render(<HandoverCard />)

    const models = await screen.findByRole('switch', { name: 'Set models, reasoning effort and retrieval' })
    expect(models).not.toBeChecked()
    await userEvent.click(models)
    expect(writes()).toHaveLength(0)

    await userEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(models).toBeChecked())
    expect(writes()).toEqual([['/api/platform/handovers/fleet_settings', expect.objectContaining({ body: '{"handedOver":true}' })]])
  })

  test('says what is lost before approvals of country law are handed over', async () => {
    fetchMock.mockImplementation(async () => Response.json(view(false)))
    render(<HandoverCard />)

    await userEvent.click(await screen.findByRole('switch', { name: 'Check sources and approve country law' }))
    expect(await screen.findByText(/no person reads that any more/)).toBeInTheDocument()
    expect(writes()).toHaveLength(0)
  })

  test('takes it back at once, without a second question', async () => {
    fetchMock.mockImplementation(async (_url, init) => Response.json(view(init?.method !== 'PUT')))
    render(<HandoverCard />)

    const models = await screen.findByRole('switch', { name: 'Set models, reasoning effort and retrieval' })
    expect(models).toBeChecked()
    await userEvent.click(models)
    await waitFor(() => expect(models).not.toBeChecked())
    expect(writes()[0]?.[1]).toMatchObject({ body: '{"handedOver":false}' })
  })

  test('shows what really applies when the answer to a change got lost', async () => {
    let stored = false
    fetchMock.mockImplementation(async (_url, init) => {
      if (init?.method !== 'PUT') return Response.json(view(stored))
      stored = true
      return new Response(null, { status: 502 })
    })
    render(<HandoverCard />)

    await userEvent.click(await screen.findByRole('switch', { name: 'Set models, reasoning effort and retrieval' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Set models, reasoning effort and retrieval' })).toBeChecked())
  })

  test('platform support sees the state and cannot change it', async () => {
    fetchMock.mockImplementation(async () => Response.json(view(false)))
    render(
      <PlatformAccessProvider permissions={[PLATFORM_PERMISSIONS.settingsView]}>
        <HandoverCard />
      </PlatformAccessProvider>,
    )

    for (const each of await screen.findAllByRole('switch')) expect(each).toBeDisabled()
    expect(screen.getByText('Only platform owners can hand confirmations over.')).toBeInTheDocument()
  })
})
