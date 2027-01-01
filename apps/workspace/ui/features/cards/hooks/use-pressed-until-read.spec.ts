import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePressedUntilRead } from './use-pressed-until-read'
import type { ServerProposal } from './use-server-proposal'

type Server = ServerProposal<'operation'>
const server = (status: string, busy: Server['busy'] = null) => ({ proposal: { status }, busy }) as Server
const PRESSED = { action: 'apply', withBody: false } as const

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const pressed = () => {
  const hook = renderHook(({ of, isRead }) => usePressedUntilRead(of, isRead), { initialProps: { of: server('proposed', PRESSED), isRead: false } })
  hook.rerender({ of: server('applied'), isRead: false })
  return hook
}

it('keeps the button pressed until what the yes did is read', () => {
  const { result, rerender } = pressed()
  expect(result.current).toMatchObject({ proposal: { status: 'proposed' }, busy: PRESSED })
  rerender({ of: server('applied'), isRead: true })
  expect(result.current).toMatchObject({ proposal: { status: 'applied' }, busy: null })
})

it('does not wait longer than a moment, and never for a card opened after the yes', () => {
  const { result } = pressed()
  act(() => void vi.advanceTimersByTime(1_000))
  expect(result.current.proposal?.status).toBe('applied')
  expect(renderHook(() => usePressedUntilRead(server('applied'), false)).result.current.proposal?.status).toBe('applied')
})
