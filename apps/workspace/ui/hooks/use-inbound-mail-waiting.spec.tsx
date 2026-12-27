import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSX } from 'react'
import { render, renderHook, waitFor } from '@testing-library/react'
import { ApiRequestError } from '@/adapters/api/api-error'
import { fixtureClient, LIST_VARIANTS } from '@/app/dev/inbound-mail/fixtures'
import {
  primeInboundMailWaiting,
  refreshInboundMailWaiting,
  resetInboundMailWaitingForTests,
  useInboundMailWaiting,
  useInboundMailWaitingShown,
} from './use-inbound-mail-waiting'

beforeEach(() => resetInboundMailWaitingForTests())

describe('useInboundMailWaiting', () => {
  it('counts the waiting mails, one read for every surface', async () => {
    const client = fixtureClient({ list: LIST_VARIANTS.many })
    const list = vi.spyOn(client, 'list')
    const first = renderHook(() => useInboundMailWaiting('p', true, client))
    const second = renderHook(() => useInboundMailWaiting('p', true, client))
    await waitFor(() => expect(first.result.current.count).toBe(9))
    expect(second.result.current).toMatchObject({ count: 9, more: false })
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('says a read that stopped at its page, so every surface writes „n+“', async () => {
    const client = fixtureClient({ list: LIST_VARIANTS['worst-case'] })
    const hook = renderHook(() => useInboundMailWaiting('p-more', true, client))
    await waitFor(() => expect(hook.result.current.count).not.toBeNull())
    expect(hook.result.current.more).toBe(true)
  })

  it('counts what the list shows as rows: an outsider’s mail yes, automatic mail (its folded group) no', async () => {
    const client = fixtureClient({ list: LIST_VARIANTS['unverified-group'] })
    const { result } = renderHook(() => useInboundMailWaiting('p', true, client))
    await waitFor(() => expect(result.current.count).toBe(3))
  })

  it('stamps each read with what it saw, so a list can tell that something arrived or was decided elsewhere', async () => {
    const client = fixtureClient({ list: LIST_VARIANTS.one })
    const { result } = renderHook(() => useInboundMailWaiting('p', true, client))
    await waitFor(() => expect(result.current.stamp).toBeTruthy())
    const first = result.current.stamp
    vi.spyOn(client, 'list').mockResolvedValue({ items: [], threadGroups: [], nextCursor: null })
    await refreshInboundMailWaiting('p', client)
    await waitFor(() => expect(result.current.stamp).not.toBe(first))
    expect(result.current.count).toBe(0)
  })

  it('reads nothing while off', () => {
    const client = fixtureClient({ list: LIST_VARIANTS.many })
    const list = vi.spyOn(client, 'list')
    const { result } = renderHook(() => useInboundMailWaiting('p', false, client))
    expect(result.current.count).toBeNull()
    expect(list).not.toHaveBeenCalled()
  })

  it('shows no number to a reader the project refuses, and never asks again', async () => {
    const client = fixtureClient()
    const list = vi.spyOn(client, 'list').mockRejectedValue(new ApiRequestError('no', 404))
    const { result } = renderHook(() => useInboundMailWaiting('p', true, client))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1))
    await refreshInboundMailWaiting('p', client)
    expect(list).toHaveBeenCalledTimes(1)
    expect(result.current.count).toBeNull()
  })

  it('reads again when a decision falls into a read that is already running', async () => {
    const client = fixtureClient({ list: LIST_VARIANTS.one })
    let answer: (page: Awaited<ReturnType<typeof client.list>>) => void = () => {}
    const list = vi.spyOn(client, 'list').mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const { result } = renderHook(() => useInboundMailWaiting('p', true, client))
    const before = await fixtureClient({ list: LIST_VARIANTS.one }).list('p')
    list.mockResolvedValue({ items: [], threadGroups: [], nextCursor: null })

    const refreshed = refreshInboundMailWaiting('p', client)
    answer(before)
    await refreshed

    expect(list).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(result.current.count).toBe(0))
  })

  it('keeps the last number when a read fails', async () => {
    const client = fixtureClient({ list: LIST_VARIANTS.one })
    const { result } = renderHook(() => useInboundMailWaiting('p', true, client))
    await waitFor(() => expect(result.current.count).toBe(1))
    vi.spyOn(client, 'list').mockRejectedValue(new ApiRequestError('down', 503))
    await refreshInboundMailWaiting('p', client)
    expect(result.current.count).toBe(1)
  })
})

describe('primeInboundMailWaiting', () => {
  function Tab(): JSX.Element {
    return <span data-testid="tab">{useInboundMailWaitingShown('p').count}</span>
  }
  function Page({ count }: { count: number }): JSX.Element {
    primeInboundMailWaiting('p', { count, more: false })
    return <Tab />
  }

  it('updates no tab when it writes the count the store already holds', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender, getByTestId } = render(<Page count={3} />)
    rerender(<Page count={3} />)
    expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/Cannot update a component/)
    expect(getByTestId('tab')).toHaveTextContent('3')
    consoleError.mockRestore()
  })
})
