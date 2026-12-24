import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { CadClientProvider } from './client-context'
import { useHighlightEndsWithCard, useShownStore } from './shown-element'

const SETTLED_MS = 150

function drawn(cardKey: string, isOver: boolean) {
  const show = vi.fn((..._asked: unknown[]) => Promise.resolve({ shown: 0, notFound: 0 }))
  const client = { ...HTTP_CAD_CLIENT, live: false, show } as unknown as CadClient
  const wrapper = ({ children }: { children: ReactNode }) => <CadClientProvider value={client}>{children}</CadClientProvider>
  const hook = renderHook(({ over }: { over: boolean }) => useHighlightEndsWithCard('p1', cardKey, over), { wrapper, initialProps: { over: isOver } })
  return { show, end: () => hook.rerender({ over: true }) }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLED_MS))

describe('a card that is decided or closed', () => {
  beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))

  it('ends the colours one of its own presses painted and leaves the person’s view where it is', async () => {
    useShownStore.setState({ key: 'change-1:all' })
    const { show, end } = drawn('change-1', false)
    end()
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(show.mock.calls[0][1]).toMatchObject({ mode: 'highlight', zoom: false, groups: [] })
    expect(useShownStore.getState().key).toBeNull()
  })

  it('leaves alone what another card or an answer painted', async () => {
    useShownStore.setState({ key: 'change-2:all' })
    const { show, end } = drawn('change-1', false)
    end()
    await settled()
    expect(show).not.toHaveBeenCalled()
    expect(useShownStore.getState().key).toBe('change-2:all')
  })

  it('leaves alone what the person shows from a card that was already decided', async () => {
    useShownStore.setState({ key: 'change-1:row-3' })
    const { show } = drawn('change-1', true)
    await settled()
    expect(show).not.toHaveBeenCalled()
  })
})
