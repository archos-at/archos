import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { useChatStore } from '@/features/chat/store'
import { render, screen } from '@/test-utils'
import type { Starter } from '@/lib/projects/project-starters-types'
import { ProjectStarters } from './ProjectStarters'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
beforeEach(() => refresh.mockClear())
afterEach(() => vi.useRealTimers())

const DECISIONS: Starter = { kind: 'decisions', documentName: 'Protokoll 3.pdf' }

test('a short button names the file, and its whole question goes into the message field', () => {
  render(<ProjectStarters starters={[DECISIONS]} />)
  const button = screen.getByRole('button', { name: 'Decisions in Protokoll 3.pdf' })
  fireEvent.click(button)
  expect(useChatStore.getState().consumeComposerPrefill()?.text).toBe(
    'What does “Protokoll 3.pdf” say was decided, and what is still open?'
  )
  expect(screen.queryByRole('status')).toBeNull()
})

test('while files are being read it asks again, once for both layouts, until the questions are there', () => {
  vi.useFakeTimers()
  const page = (starters: Starter[]) => (
    <>
      <ProjectStarters starters={starters} />
      <ProjectStarters starters={starters} />
    </>
  )
  const { rerender } = render(page([]))
  expect(screen.getAllByRole('status')).toHaveLength(2)
  expect(screen.queryByRole('button')).toBeNull()
  vi.advanceTimersByTime(8000)
  expect(refresh).toHaveBeenCalledTimes(1)
  rerender(page([DECISIONS]))
  vi.advanceTimersByTime(60_000)
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('a file that stays stuck does not keep the page asking', () => {
  vi.useFakeTimers()
  render(<ProjectStarters starters={[]} />)
  vi.advanceTimersByTime(10 * 60_000)
  const asked = refresh.mock.calls.length
  vi.advanceTimersByTime(60 * 60_000)
  expect(refresh).toHaveBeenCalledTimes(asked)
})
