import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { PRESSES_META_KEY } from '@/lib/agent-api/records-meta'
import { KeepMeasured } from '../plan-measure/keep-measured'
import { ChangeActions, NOTHING_NOTED } from '../plan-compare/change-actions'
import { PressesProvider, pressesIn } from './presses'
import { answerOf, specApp } from './spec-app'

const { app } = specApp(() => answerOf({}))
const change = { page: 1, x: 0.1, y: 0.1, w: 0.1, h: 0.1, label: 'Wall moved' } as Parameters<typeof ChangeActions>[0]['change']

const show = (presses: boolean) =>
  render(
    <PressesProvider value={presses}>
      <KeepMeasured app={app} tool="plan-measure-keep" args={{}} label="Keep" kept={() => ({ shown: '', told: '' })} />
      <ChangeActions note={NOTHING_NOTED} onNote={() => {}} app={app} change={change} number={1} documentId="d" page={1} name="EG.pdf" />
    </PressesProvider>,
  )

describe('a view the person can only look at', () => {
  it('reads it from the result, and may press where the server says nothing', () => {
    expect(pressesIn({ content: [], _meta: { [PRESSES_META_KEY]: false } })).toBe(false)
    expect(pressesIn({ content: [] })).toBe(true)
    expect(pressesIn(null)).toBe(true)
  })

  it('shows no button that would be refused', () => {
    show(false)
    expect(screen.queryByTestId('measured-keep')).toBeNull()
    expect(screen.queryByTestId('plan-compare-point')).toBeNull()
  })

  it('shows them where the person can press', () => {
    show(true)
    expect(screen.getByTestId('measured-keep')).toBeInTheDocument()
    expect(screen.getByTestId('plan-compare-point')).toBeInTheDocument()
  })
})
