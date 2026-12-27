// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/features/chat/types'
import type { Findings } from '@/lib/conversations/message-findings'
import { previousRunFindings } from './carry-forward'

const findings: Findings = {
  v: 1,
  items: [
    {
      requirement: 'Zweiter Fluchtweg',
      status: 'open',
      grounding: 'open',
      citations: [],
      comment: 'Fluchtniveau unbekannt.',
    },
    {
      requirement: 'Feuerwiderstand',
      value: 'REI 60',
      status: 'met',
      grounding: 'sourced',
      citations: [1],
      reference: { document: 'OIB-RL 2', section: 'Tabelle 1b' },
    },
  ],
}

const message = (overrides: Partial<ChatMessage>): ChatMessage => ({
  id: 'm',
  role: 'assistant',
  content: '',
  timestamp: new Date('2026-09-22T10:00:00Z'),
  messageType: 'agent_response',
  ...overrides,
})

describe('previousRunFindings', () => {
  const ledger = {
    runId: 'r',
    status: 'done',
    phases: [],
    steps: [],
    startedAt: 'x',
    updatedAt: 'x',
  } as never
  it('finds the most recent earlier run with findings, skipping chat answers', () => {
    const thread = [
      message({ id: 'a', runLedger: ledger, findings }),
      message({ id: 'b', content: 'Eine Antwort ohne Lauf.' }),
      message({ id: 'c', runLedger: ledger }),
    ]
    expect(previousRunFindings(thread, 'c')).toBe(findings)
    expect(previousRunFindings(thread, 'a')).toBeUndefined()
  })
})
