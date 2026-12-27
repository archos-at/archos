/**
 * @vitest-environment node
 */

import { describe, it, expect } from 'vitest'
import { emptyRunLedger, failRun, finishRun, setRunStatus } from '@/lib/runs/run-ledger'
import type { RunStatus } from '@/lib/runs/run-ledger-types'
import {
  hasFinishedRun,
  hasLiveRun,
  isEmptyChat,
  liveRunMessages,
} from './session-activity'
import type { ChatMessage } from '../types'

const makeMessage = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'msg-1',
  role: 'assistant',
  content: '',
  timestamp: new Date(),
  ...overrides,
})

const runMessage = (id: string, status: RunStatus): ChatMessage =>
  makeMessage({
    id,
    messageType: 'agent_response',
    runLedger: ledgerAt(`run-${id}`, status),
  })

const ledgerAt = (runId: string, status: RunStatus) => {
  const created = emptyRunLedger(runId)
  return setRunStatus(status === 'interrupted' ? setRunStatus(created, 'running') : created, status)
}

describe('isEmptyChat', () => {
  it('is true without messages, or with notices alone', () => {
    expect(isEmptyChat({ messages: [] })).toBe(true)
    expect(
      isEmptyChat({ messages: [makeMessage({ messageType: 'status' }), makeMessage({ id: 'e', messageType: 'error' })] })
    ).toBe(true)
  })

  it.each([['user'], ['agent_response'], ['assistant'], ['prompt'], [undefined]] as const)(
    'is false once it holds a message of type %s',
    (messageType) => {
      expect(isEmptyChat({ messages: [makeMessage({ messageType })] })).toBe(false)
    }
  )

  it('is false for a chat that hides its messages or that the agent began, even with none to show', () => {
    expect(isEmptyChat({ messages: [], contentLocked: true })).toBe(false)
    expect(isEmptyChat({ messages: [], startedByAgent: true })).toBe(false)
  })
})

describe('hasLiveRun', () => {
  it('is false for a thread without runs', () => {
    expect(hasLiveRun([])).toBe(false)
    expect(hasLiveRun([makeMessage({ messageType: 'agent_response' })])).toBe(false)
  })

  it.each([['created'], ['running'], ['waiting']] as const)('is true while a run is %s', (status) => {
    expect(hasLiveRun([runMessage('a', status)])).toBe(true)
  })

  it.each([['done'], ['failed'], ['cancelled'], ['interrupted']] as const)(
    'is false once every run is %s',
    (status) => {
      expect(hasLiveRun([runMessage('a', status)])).toBe(false)
    }
  )

  it('is true when ANY run in the thread is live, not only the latest', () => {
    expect(hasLiveRun([runMessage('a', 'running'), runMessage('b', 'done')])).toBe(true)
  })

  it('reads a ledger with no status word off its terminal fields', () => {
    const done = makeMessage({
      messageType: 'agent_response',
      runLedger: finishRun(emptyRunLedger('run-x'), { filedAt: '2026-01-01T00:00:00.000Z' }),
    })
    const failed = makeMessage({
      id: 'f',
      messageType: 'agent_response',
      runLedger: failRun(emptyRunLedger('run-y'), 'Abbruch'),
    })
    expect(hasLiveRun([done, failed])).toBe(false)
  })
})

describe('liveRunMessages', () => {
  it('returns only the run messages whose run is still live', () => {
    const live = runMessage('a', 'running')
    const done = runMessage('b', 'done')
    const chat = makeMessage({ id: 'c', messageType: 'agent_response' })
    expect(liveRunMessages([chat, live, done])).toEqual([live])
  })
})

describe('hasFinishedRun', () => {
  it('is true when a run finished with a report', () => {
    expect(hasFinishedRun([runMessage('a', 'done')])).toBe(true)
  })

  it('is false for a failed, stopped or still-going run', () => {
    expect(hasFinishedRun([runMessage('a', 'failed')])).toBe(false)
    expect(hasFinishedRun([runMessage('a', 'cancelled')])).toBe(false)
    expect(hasFinishedRun([runMessage('a', 'running')])).toBe(false)
  })
})
