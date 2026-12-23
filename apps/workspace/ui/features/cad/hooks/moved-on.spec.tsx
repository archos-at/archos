import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, SCENES } from '@/app/dev/_fixtures/cad'
import { CadClientProvider } from './client-context'
import type { ChangeOnCard } from '../lib/change-decision'
import { changeMovedOn, highlightMovedOn, resetMovedOn, useMovedOn } from './moved-on'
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

  it('counts a highlight as moved on once the program no longer shows it, and one that showed nothing never', () => {
    expect(highlightMovedOn({ elements: 4, showing: true, paintedNothing: false })).toBe(false)
    expect(highlightMovedOn({ elements: 4, showing: false, paintedNothing: false })).toBe(true)
    expect(highlightMovedOn({ elements: 0, showing: false, paintedNothing: false })).toBe(false)
  })

  it('keeps an answer whose elements wait for the person’s own press, since nothing of it was painted', () => {
    expect(highlightMovedOn({ elements: 2, showing: false, paintedNothing: true })).toBe(false)
  })

  it('forgets a highlight shown again, and keeps the same state when nothing changed', () => {
    const { mark } = useMovedOn.getState()
    mark('highlights', 'answer-1', true)
    const marked = useMovedOn.getState()
    mark('highlights', 'answer-1', true)
    expect(useMovedOn.getState()).toBe(marked)
    mark('highlights', 'answer-1', false)
    expect(useMovedOn.getState().highlights).toEqual({})
  })

  it('is told by the change itself, wherever its card is read', async () => {
    const change = { status: 'applied', revertedBy: null, changes: [], outcome: null } as unknown as ChangeOnCard
    const client = { ...fakeCadClient(SCENES['browser-new']), change: () => Promise.resolve(change) }
    const wrapper = ({ children }: { children: ReactNode }) => <CadClientProvider value={client}>{children}</CadClientProvider>
    renderHook(() => useCadChange('p1', 'change-1'), { wrapper })
    await waitFor(() => expect(useMovedOn.getState().changes).toEqual({ 'change-1': true }))
  })
})
