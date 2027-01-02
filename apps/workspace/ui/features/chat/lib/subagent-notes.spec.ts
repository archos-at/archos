import { expect, test } from 'vitest'
import { foldTurnEvents, withSentSteer, initialTurnView } from '@/lib/turns/turn-fold'
import { foldScene } from '@/test-utils/work-list-scenes'
import { subagentScene } from '@/test-utils/subagent-scene'
import { steerNotesOf, waitingNotesOf } from './steer-notes'
import { sessionEntries, subagentsOf } from './subagents'

const note = (id: string, runId: string, at: number, text: string) => ({
  id,
  userMessageId: 'q',
  timestamp: new Date(at).toISOString(),
  isComplete: true,
  kind: 'status' as const,
  slot: 'steer' as const,
  subagentRunId: runId,
  turnEvent: { key: 'status.steer.applied', values: { text, round: '2' } },
})

test('a note to a subagent stands in its session where it was written, and not under the question', () => {
  const steps = foldScene(subagentScene({ until: 5000 }))
  const first = steps.findIndex((step) => step.id === 'call:rails0')
  const withNote = [...steps.slice(0, first + 1), note('steer:n1', 'rails', 1, 'Nur Balkone'), ...steps.slice(first + 1)]
  const rails = subagentsOf(withNote).find(({ runId }) => runId === 'rails')!
  expect(sessionEntries(rails).map((entry) => (entry.kind === 'note' ? entry.note.text : entry.row.id))).toEqual([
    'call:rails0',
    'Nur Balkone',
    'call:rails1',
  ])
  expect(steerNotesOf(withNote)).toEqual([])
})

test('a note to a subagent keeps its address from the press until it is read', () => {
  const sent = withSentSteer(initialTurnView('t1', 'c1'), 'n1', 'Nur Balkone', 'rails')
  expect(waitingNotesOf(sent, { answering: false, offline: false })).toEqual([])
  const envelope = { v: 2 as const, conversation_id: 'c1', turn_id: 't1', ts: 1, type: 'CUSTOM' as const }
  const read = foldTurnEvents(sent, [
    { ...envelope, seq: 1, name: 'steer_received', value: { steer_id: 'n1', text: 'Nur Balkone', subagent_run_id: 'rails' } },
    { ...envelope, seq: 2, name: 'steer_applied', value: { steer_id: 'n1', round: 2 } },
  ])
  expect(steerNotesOf(read!.stepOrder.map((id) => read!.steps[id]), 'rails')).toEqual([{ id: 'steer:n1', text: 'Nur Balkone', read: true }])
})
