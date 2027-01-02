import userEvent from '@testing-library/user-event'
import { render, screen, within } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import { chatCopy } from '@/i18n/namespaces/chat'
import { translatorFor } from '@/i18n/namespace'
import { sanitizeThinkingSteps, type StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { foldScene } from '@/test-utils/work-list-scenes'
import { subagentCitations, subagentScene } from '@/test-utils/subagent-scene'
import { derivationOverview } from '../../lib/derivation-basis'
import { ownSteps, subagentsOf } from '../../lib/subagents'
import { liveLine } from '../../lib/turn-events'
import { ChatThinking } from '../ChatThinking'
import { SubagentList } from './SubagentList'

const tEn = translatorFor(chatCopy, 'en')

const row = (id: string, fields: Partial<StoredThinkingStep>): StoredThinkingStep => ({
  id,
  userMessageId: 'question',
  timestamp: '2026-11-20T09:00:00.000Z',
  isComplete: true,
  kind: 'tool',
  ...fields,
})
const stored = (runId: string, name: string, detail: StoredThinkingStep['detail'] = {}, parent?: string) =>
  row(`subagent:${runId}`, { kind: 'status', detail: { name, status: 'ok', ...detail }, subagentRunId: parent })

const DEEP_RESEARCH: StoredThinkingStep[] = [
  row('status:escalation', { kind: 'status', slot: 'escalation' }),
  stored('deep', 'deep_researcher'),
  stored('plan', 'planner-agent', {}, 'deep'),
  row('tool:5a2d', { tool: 'knowledge_search', subagentRunId: 'plan' }),
  stored('section', 'researcher-agent', { status: 'error', description: 'Brandabschnittsgröße' }, 'deep'),
]

const at = (until: number) => foldScene(subagentScene({ until }))
const rows = () => screen.getAllByTestId('subagent')

describe('a turn that hands parts to subagents', () => {
  test('says once that several parts run, and not the lookup of one of them', () => {
    expect(liveLine(at(700), tEn, null)).toContain('03 Einreichung')
    expect(liveLine(at(4700), tEn, null)).toBe('Working on several parts …')
    expect(liveLine(at(13_000), tEn, null)).toBe('Going through the results …')
  })

  test('goes through the results even where the chat itself had looked up nothing', () => {
    const delegated = at(13_000).filter((step) => step.kind !== 'action' || step.subagentRunId)
    expect(liveLine(delegated, tEn, null)).toBe('Going through the results …')
  })

  test('each line says what its subagent does, then what it found', () => {
    render(<SubagentList agents={subagentsOf(at(8500))} />)
    expect(rows().map((item) => item.dataset.status)).toEqual(['running', 'ok', 'running'])
    expect(rows()[0]).toHaveTextContent(/Fluchtwege, working.*Einreichplan/)
    expect(rows()[1]).toHaveTextContent('Absturzsicherungen, doneAlle Geländer sind 1,10 m hoch')
  })

  test('a line opens to the whole session of its subagent: its task, steps, sources and report', async () => {
    const user = userEvent.setup()
    render(<SubagentList agents={subagentsOf(at(13_000))} />)
    await user.click(within(rows()[1]).getByRole('button'))
    const part = (name: string) => within(screen.getByRole('region', { name }))
    expect(part('Task').getByText(/^Höhe der Geländer/)).toBeInTheDocument()
    expect(part('Sources').getAllByRole('listitem')).toHaveLength(2)
    expect(part('Report').getByText(/1,10 m, Brandschutzkonzept/)).toBeInTheDocument()
    expect(within(rows()[1]).getAllByTestId('work-row')).toHaveLength(2)
    expect(screen.getAllByTestId('work-row')).toHaveLength(2)
  })

  test('a part that failed says that it has no result', () => {
    render(<SubagentList agents={subagentsOf(foldScene(subagentScene({ fails: true })))} />)
    expect(rows()[2]).toHaveTextContent('Brandabschnitte, failedEnded without a result')
  })

  test('stands under the live line while it runs, and in the derivation once answered', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ChatThinking steps={at(8500)} isThinking />)
    expect(screen.getByTestId('thinking-subagents')).toBeInTheDocument()
    rerender(<ChatThinking steps={at(Infinity)} isThinking={false} citations={subagentCitations()} defaultOpen={false} />)
    await user.click(screen.getByRole('button', { name: /9\s?steps/ }))
    expect(within(screen.getByTestId('subagent-list')).getByText('Subtasks')).toBeInTheDocument()
  })

  test('a subagent somebody reads stays open where it is when the answer arrives', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ChatThinking steps={at(8500)} isThinking />)
    await user.click(within(rows()[1]).getByRole('button'))
    rerender(<ChatThinking steps={at(Infinity)} isThinking={false} citations={subagentCitations()} />)
    expect(within(screen.getByTestId('thinking-subagents')).getByTestId('subagent-session')).toBeInTheDocument()
  })

  test('the derivation counts what subagents looked up, and keeps it out of the chat’s own steps', () => {
    const steps = at(Infinity)
    expect(derivationOverview(steps, [])).toMatchObject({ steps: 9, open: 0, single: null, researched: true })
    expect(ownSteps(steps).filter((step) => step.kind === 'action').map((step) => step.id)).toEqual(['call:own'])
  })
})

test('a stored turn keeps every subagent and what it did', () => {
  const steps = at(Infinity)
  expect(subagentsOf(sanitizeThinkingSteps(steps) ?? [])).toEqual(subagentsOf(steps))
})

describe('a deep research stored before', () => {
  test('keeps its subagents in the reader’s words, under the one that started them', () => {
    const [deep, ...others] = subagentsOf(DEEP_RESEARCH)
    expect(others).toEqual([])
    expect(deep.children.map((child) => [child.name, child.status])).toEqual([
      ['planner-agent', 'ok'],
      ['researcher-agent', 'error'],
    ])
    render(<SubagentList agents={[deep]} headed />)
    expect(rows()[0]).toHaveTextContent('Deep research')
    expect(rows()[2]).toHaveTextContent('Research, failedBrandabschnittsgröße')
  })
})
