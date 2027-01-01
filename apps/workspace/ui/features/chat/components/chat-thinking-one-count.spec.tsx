// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { fireEvent, render, screen, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useLayoutStore } from '@/features/layout/store'
import { foldScene } from '@/test-utils/work-list-scenes'
import { call } from '@/test-utils/work-list-scene-steps'
import { ChatThinking } from './ChatThinking'
import { plain, tEn } from './chat-thinking.fixtures'

vi.mock('@/hooks/use-reduced-motion', () => ({ useReducedMotion: () => false }))

const listed = (id: string, at: number, status = 'ok') =>
  call(id, at, 300, { round: 1, verb: 'workspace', target: 'project-list', status, counts: { items: 14 } })

const label = () => document.querySelector('[data-derivation-label]')!

beforeEach(() => useLayoutStore.setState({ showTechnicalReasoning: false }))

describe('the header and the opened list count the same steps', () => {
  test('counts every call of a round, and a folded row says its count once', () => {
    const steps = foldScene([...listed('call:a1', 100), ...listed('call:a2', 120), ...listed('call:a3', 140)])
    render(<ChatThinking steps={steps} isThinking={false} defaultOpen />)

    expect(label()).toHaveTextContent(/^Reasoning · 3\ssteps$/)
    const gist = screen.getByTestId('work-round-gist')
    expect(gist).toHaveTextContent(/^3\swork steps$/)
    fireEvent.click(gist)
    const rows = screen.getAllByTestId('work-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent(/3\swork steps/)
    expect(rows[0]).not.toHaveTextContent(plain(tEn('thinking.work.times', { count: 3 })))
  })

  test('says in a narrow panel too what the warning is about, in the words of the list', () => {
    const steps = foldScene([...listed('call:b1', 100), ...call('call:b2', 120, 300, { round: 1, verb: 'workspace', target: 'task-list', status: 'error', failure: 'unavailable' })])
    render(<ChatThinking steps={steps} isThinking={false} />)

    const pill = screen.getByTestId('derivation-warning')
    expect(within(pill).getByText(/^1\swork step failed$/)).toBeInTheDocument()
    expect(within(pill).getByText('Reads the automations · failed')).toBeInTheDocument()
    expect(pill).toHaveAttribute('title', 'Reads the automations · failed')
    expect(within(pill).queryByText(/^\d+$/)).toBeNull()
    expect(label()).toHaveTextContent(/^Reasoning · 2\ssteps$/)
  })
})

describe('a warning of failed steps says what failed', () => {
  const failing = (id: string, at: number, verb: string) =>
    call(id, at, 300, { round: 1, verb, target: verb === 'workspace' ? 'cad-read' : 'Richtlinie 4', query: 'Treppe', status: 'error', failure: 'unavailable' })

  test('counts each kind of step, the most first, beside how many failed in all', () => {
    const steps = foldScene([
      ...listed('call:c0', 80),
      ...failing('call:c1', 100, 'workspace'),
      ...failing('call:c2', 120, 'search'),
      ...failing('call:c3', 140, 'workspace'),
    ])
    render(<ChatThinking steps={steps} isThinking={false} />)

    const pill = screen.getByTestId('derivation-warning')
    expect(pill).toHaveAttribute('title', '3\u00A0steps failed: 2\u00A0queries in Archicad, 1\u00A0search')
    expect(within(pill).getByText(/^3\ssteps failed$/)).toBeInTheDocument()
    expect(within(pill).getByText(/^3\ssteps failed: 2\squeries in Archicad, 1\ssearch$/)).toBeInTheDocument()
  })
})
