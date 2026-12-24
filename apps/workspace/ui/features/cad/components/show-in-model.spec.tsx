import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { CadClientProvider } from '../hooks/client-context'
import { useShownStore } from '../hooks/shown-element'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { ShowInModel } from './show-in-model'

function drawn(guids: readonly string[]) {
  const show = vi.fn<CadClient['show']>(() => Promise.resolve({ shown: guids.length, notFound: 0 }))
  const client = { ...HTTP_CAD_CLIENT, live: false, show } as unknown as CadClient
  const within = (children: ReactNode) => (
    <I18nProvider initialLocale="de" fixedLocale>
      <CadClientProvider value={client}>{children}</CadClientProvider>
    </I18nProvider>
  )
  const view = render(within(<ShowInModel projectId="p1" changeId="c1" guids={guids} view="plan" />))
  return { show, redraw: (next: readonly string[]) => view.rerender(within(<ShowInModel projectId="p1" changeId="c1" guids={next} view="plan" />)) }
}

describe('the elements of a change shown in the program', () => {
  beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))

  it('takes off its colours once nothing of the change is left to show, and leaves the person’s view where it is', async () => {
    const { show, redraw } = drawn(['guid-1', 'guid-2'])
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    redraw([])
    await waitFor(() => expect(show).toHaveBeenCalledTimes(2))
    expect(show.mock.calls[1][1]).toMatchObject({ mode: 'highlight', zoom: false, groups: [] })
  })

  it('shows the elements again on a second press, and has no end of its own beside the one above the message field', async () => {
    const { show } = drawn(['guid-1'])
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: 'Hervorhebung beenden' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(show.mock.calls[1]?.[1]).toMatchObject({ mode: 'highlight', zoom: true }))
  })
})
