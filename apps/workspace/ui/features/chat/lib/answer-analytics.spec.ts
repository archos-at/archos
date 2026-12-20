/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { ChatMessage, CitationSource } from '../types'
import { initialTurnView, type TurnView } from '@/lib/turns/turn-fold'
import { answerCompletionOf } from './answer-analytics'

const running = initialTurnView('turn-1', 'conv-1')
const ended = (patch: Partial<TurnView>): TurnView => ({ ...running, phase: 'finished', outcome: 'answered', ...patch })

const citation = (id: string, kind: CitationSource['kind']): CitationSource => ({
  id,
  content: 'x',
  timestamp: new Date(0),
  kind,
})

const answer = (patch: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'answer-1',
  role: 'assistant',
  content: 'text',
  timestamp: new Date(0),
  messageType: 'agent_response',
  ...patch,
})

describe('answerCompletionOf', () => {
  it('carries no text, title, file name or id', () => {
    const completion = answerCompletionOf(
      ended({}),
      running,
      answer({ content: 'Brüstungshöhe', citations: [{ ...citation('a', 'project'), title: 'Plan_EG.pdf', fileName: 'Plan_EG.pdf' }] }),
      1
    )
    expect(JSON.stringify(completion)).not.toMatch(/Brüstung|Plan_EG|turn-1|conv-1|answer-1/)
  })
})
