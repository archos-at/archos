import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, SCENES } from '@/app/dev/_fixtures/cad'
import { CadClientProvider } from './client-context'
import type { ChangeOnCard } from '../lib/change-decision'
import { changeMovedOn, resetMovedOn, useMovedOn } from './moved-on'
import { useCadChange } from './use-cad-change'

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: null }) }))

beforeEach(resetMovedOn)

describe('what an answer put in the model, moved on', () => {
  it('counts a change as moved on once it is no longer waiting: carried out, closed, or undone', () => {
    expect(changeMovedOn({ status: 'previewed', revertedBy: null })).toBe(false)
    for (const status of ['applying', 'applied', 'superseded', 'dismissed', 'withdrawn'] as const) {
      expect(changeMovedOn({ status, revertedBy: null })).toBe(true)
    }
    expect(changeMovedOn({ status: 'applied', revertedBy: 'change-2' })).toBe(true)
  })

  it('forgets a change that waits again, and keeps the same state when nothing changed', () => {
    const { mark } = useMovedOn.getState()
    mark('change-1', true)
    const marked = useMovedOn.getState()
    mark('change-1', true)
    expect(useMovedOn.getState()).toBe(marked)
    mark('change-1', false)
    expect(useMovedOn.getState().changes).toEqual({})
  })

  it('is told by the change itself, wherever its card is read', async () => {
    const change = { status: 'applied', revertedBy: null, changes: [], outcome: null } as unknown as ChangeOnCard
    const client = { ...fakeCadClient(SCENES['browser-new']), change: () => Promise.resolve(change) }
    const wrapper = ({ children }: { children: ReactNode }) => <CadClientProvider value={client}>{children}</CadClientProvider>
    renderHook(() => useCadChange('p1', 'change-1'), { wrapper })
    await waitFor(() => expect(useMovedOn.getState().changes).toEqual({ 'change-1': true }))
  })
})
