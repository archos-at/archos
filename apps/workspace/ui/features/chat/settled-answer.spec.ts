import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@/features/chat/types'
import { settledAnswer } from './settled-answer'

const answer = (cards: unknown[] = []) =>
  ({ messageType: 'agent_response', content: 'x'.repeat(2_000), answerMeta: { kind: 'work' }, cards }) as unknown as ChatMessage
const proposal = (operation: string) => ({ type: 'operation_proposal', operation })

describe('settledAnswer', () => {
  it('knows an answer that proposes an automation or a change to one', () => {
    expect(settledAnswer(answer([proposal('task-create')]), 'p1')?.ofAutomation).toBe(true)
    expect(settledAnswer(answer([proposal('task-update')]), 'p1')?.ofAutomation).toBe(true)
    expect(settledAnswer(answer([proposal('document-upload')]), 'p1')?.ofAutomation).toBe(false)
  })

  it('knows an answer that a run delivered', () => {
    expect(settledAnswer(answer(), 'p1', { inRun: true })?.ofAutomation).toBe(true)
    expect(settledAnswer(answer(), 'p1')?.ofAutomation).toBe(false)
  })
})
