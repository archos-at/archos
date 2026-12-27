import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { useChatStore } from '@/features/chat/store'
import { render, screen } from '@/test-utils'
import type { Starter } from '@/lib/projects/project-starters-types'
import { ProjectStarters } from './ProjectStarters'

const refresh = vi.hoisted(() => vi.fn())
const live = vi.hoisted(() => ({ hear: [] as (() => void)[], shelves: [] as unknown[] }))
vi.mock('@/features/realtime/use-shelf-live', () => ({
  useShelfLive: (shelf: unknown, onChange: () => void, { enabled }: { enabled: boolean }) => {
    if (!enabled) return
    live.shelves.push(shelf)
    live.hear.push(onChange)
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
beforeEach(() => {
  refresh.mockClear()
  live.hear = []
  live.shelves = []
})
afterEach(() => vi.useRealTimers())

const DECISIONS: Starter = { kind: 'decisions', documentName: 'Protokoll 3.pdf' }

test('a short button names the file, and its whole question goes into the message field', () => {
  render(<ProjectStarters projectId="p1" starters={[DECISIONS]} />)
  const button = screen.getByRole('button', { name: 'Decisions in Protokoll 3.pdf' })
  fireEvent.click(button)
  expect(useChatStore.getState().consumeComposerPrefill()?.text).toBe(
    'What does “Protokoll 3.pdf” say was decided, and what is still open?'
  )
  expect(screen.queryByRole('status')).toBeNull()
})

test('while files are being read it asks when the project’s files change, once for both layouts, until the questions are there', () => {
  vi.useFakeTimers()
  const page = (starters: Starter[]) => (
    <>
      <ProjectStarters projectId="p1" starters={starters} />
      <ProjectStarters projectId="p1" starters={starters} />
    </>
  )
  const { rerender } = render(page([]))
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('You can already ask')
  expect(screen.queryByRole('button')).toBeNull()
  expect(live.shelves).toEqual([{ kind: 'project', projectId: 'p1' }, { kind: 'project', projectId: 'p1' }])
  for (const hear of live.hear) hear()
  vi.advanceTimersByTime(1000)
  expect(refresh).toHaveBeenCalledTimes(1)

  live.hear = []
  rerender(page([DECISIONS]))
  expect(live.hear).toEqual([])
  vi.advanceTimersByTime(10 * 60_000)
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('without word from the channel it still asks, now and then', () => {
  vi.useFakeTimers()
  render(<ProjectStarters projectId="p1" starters={[]} />)
  vi.advanceTimersByTime(31_000)
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('a file that stays stuck does not keep the page asking', () => {
  vi.useFakeTimers()
  render(<ProjectStarters projectId="p1" starters={[]} />)
  vi.advanceTimersByTime(10 * 60_000)
  const asked = refresh.mock.calls.length
  vi.advanceTimersByTime(60 * 60_000)
  expect(refresh).toHaveBeenCalledTimes(asked)
})
