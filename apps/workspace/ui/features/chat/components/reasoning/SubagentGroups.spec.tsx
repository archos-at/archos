import { render, screen, within } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { SubagentGroups, subagentGroups } from './SubagentGroups'

const row = (id: string, fields: Partial<StoredThinkingStep>): StoredThinkingStep => ({
  id,
  userMessageId: 'question',
  timestamp: '2026-11-20T09:00:00.000Z',
  isComplete: true,
  kind: 'tool',
  ...fields,
})
const subagent = (runId: string, name: string, detail: StoredThinkingStep['detail'] = {}, parent?: string) =>
  row(`subagent:${runId}`, { kind: 'status', detail: { name, status: 'ok', ...detail }, subagentRunId: parent })

const STORED: StoredThinkingStep[] = [
  row('status:escalation', { kind: 'status', slot: 'escalation' }),
  subagent('deep', 'deep_researcher'),
  subagent('plan', 'planner-agent', {}, 'deep'),
  row('tool:4f1c', { tool: 'task', subagentRunId: 'deep' }),
  row('tool:5a2d', { tool: 'knowledge_search', subagentRunId: 'plan' }),
  row('status:retrieval:1', { kind: 'retrieval', round: 1, subagentRunId: 'deep' }),
  subagent('escape', 'researcher-agent', { description: 'Fluchtweglänge OIB-RL 4 Pkt. 2.8' }, 'deep'),
  subagent(
    'section',
    'researcher-agent',
    { status: 'error', description: 'Brandabschnittsgröße OIB-RL 2 Tabelle 1b' },
    'deep'
  ),
  subagent('write', 'writer-agent', {}, 'deep'),
]

describe('subagentGroups', () => {
  test('nests the planner, the researchers and the writer under deep research, in start order', () => {
    const [deep, ...others] = subagentGroups(STORED)
    expect(others).toEqual([])
    expect(deep.name).toBe('deep_researcher')
    expect(deep.children.map((child) => [child.name, child.status])).toEqual([
      ['planner-agent', 'ok'],
      ['researcher-agent', 'ok'],
      ['researcher-agent', 'error'],
      ['writer-agent', 'ok'],
    ])
    expect(deep.steps.map((step) => step.id)).toEqual(['tool:4f1c', 'status:retrieval:1'])
    expect(deep.children[0].steps.map((step) => step.id)).toEqual(['tool:5a2d'])
  })
})

describe('SubagentGroups', () => {
  test('draws each subagent in the reader’s words, nested, with how it ended', () => {
    render(<SubagentGroups steps={STORED} />)
    const region = screen.getByRole('region', { name: 'Subagents' })
    const groups = within(region).getAllByTestId('subagent-group')
    expect(groups.map((group) => group.dataset.status)).toEqual(['ok', 'ok', 'ok', 'error', 'ok'])
    expect(groups[0]).toHaveTextContent('Deep research')
    expect(within(groups[0]).getByText('2 steps')).toBeInTheDocument()
    expect(groups[3]).toHaveTextContent('Research')
    expect(groups[3]).toHaveTextContent('failed')
    expect(groups[3]).toHaveTextContent('Brandabschnittsgröße OIB-RL 2 Tabelle 1b')
  })
})
