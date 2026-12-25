import { fireEvent, render, screen, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useLayoutStore } from '@/features/layout/store'
import { foldScene } from '@/test-utils/work-list-scenes'
import { call } from '@/test-utils/work-list-scene-steps'
import { ChatThinking } from './ChatThinking'

vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => false }))

const read = (id: string, at: number, query: string, status = 'ok') =>
  call(id, at, 300, { round: 1, verb: 'workspace', target: 'cad-read', query, status, ...(status === 'ok' ? { counts: { items: 6 } } : {}) })

const scene = () =>
  foldScene([
    ...read('call:r1', 100, 'Zone'),
    ...read('call:r2', 120, 'Zone'),
    ...read('call:r3', 140, 'Zone'),
    ...read('call:r4', 160, 'Zone'),
    ...read('call:r5', 180, 'Door', 'error'),
  ])

const FAILED = 'Reads in Archicad: doors · failed'

beforeEach(() => useLayoutStore.setState({ showTechnicalReasoning: false }))

describe('a step that failed names itself and is found where the list opens', () => {
  test('the warning says what the step did, in the words of its row', () => {
    render(<ChatThinking steps={scene()} isThinking={false} />)
    const pill = screen.getByTestId('derivation-warning')
    expect(pill).toHaveAttribute('title', FAILED)
    expect(within(pill).getByText(/^1\squery in Archicad failed$/)).toBeInTheDocument()
  })

  test('opened, the step that holds it is open and leads with it; the rest are queries in Archicad', () => {
    render(<ChatThinking steps={scene()} isThinking={false} defaultOpen />)
    const gist = screen.getByTestId('work-round-gist')
    expect(gist).toHaveAttribute('aria-expanded', 'true')
    expect(gist).toHaveTextContent(/^Reads in Archicad: doors · failed · \+4\smore$/)
    const failed = screen.getAllByTestId('work-row').find((row) => row.dataset.status === 'error')
    expect(failed).toHaveTextContent(/Reads in Archicad: doors/)
    expect(screen.getAllByTestId('work-row')[0]).toHaveTextContent(/^4\squeries in Archicad/)
  })

  test('the person can still fold it away', () => {
    render(<ChatThinking steps={scene()} isThinking={false} defaultOpen />)
    fireEvent.click(screen.getByTestId('work-round-gist'))
    expect(screen.getByTestId('work-round-gist')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryAllByTestId('work-row')).toHaveLength(0)
  })
})
