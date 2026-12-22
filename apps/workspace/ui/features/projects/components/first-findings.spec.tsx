import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { FirstFindings } from './first-findings'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
beforeEach(() => refresh.mockClear())

const READ = { id: 'd1', name: 'Grundriss EG.pdf', finding: 'Grundriss des Erdgeschosses, M 1:100.', reading: false }
const READING = { id: 'd2', name: 'Bescheid.pdf', finding: null, reading: true }

describe('what the files say, under the first empty chat', () => {
  test('each file opens itself and says what is in it, or that it is being read', () => {
    render(<FirstFindings findings={{ projectId: 'p1', documents: [READ, READING], starters: [] }} />)
    const [first, second] = screen.getAllByTestId('first-finding')
    expect(first).toHaveAttribute('href', '/app/projects/p1/files?doc=d1')
    expect(first).toHaveTextContent(READ.finding)
    expect(second).toHaveTextContent('being read')
  })

  test('asks for itself again while a file is being read, once for both layouts, and stops after', () => {
    vi.useFakeTimers()
    const page = (document: typeof READ | typeof READING) => (
      <>
        <FirstFindings findings={{ projectId: 'p1', documents: [document], starters: [] }} />
        <FirstFindings findings={{ projectId: 'p1', documents: [document], starters: [] }} />
      </>
    )
    const { rerender } = render(page(READING))
    vi.advanceTimersByTime(8000)
    expect(refresh).toHaveBeenCalledTimes(1)
    rerender(page(READ))
    vi.advanceTimersByTime(60_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
