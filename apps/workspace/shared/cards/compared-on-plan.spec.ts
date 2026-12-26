import { describe, expect, it } from 'vitest'
import type { AnswerMessage } from './answer-places'
import { comparedOnPlan, comparisonKey } from './compared-on-plan'

const NEWER = '00000000-0000-4000-8000-0000000000d2'
const older = (digit: number): string => `00000000-0000-4000-8000-0000000000c${digit}`

const answer = (olderId: string, changes: unknown[] = [{ region: [0.1, 0.1, 0.2, 0.2], label: 'Neue Tür' }]): AnswerMessage => ({
  role: 'assistant',
  timestamp: new Date('2026-12-08T09:00:00Z'),
  cards: [{ type: 'revision_compare', older_id: olderId, newer_id: NEWER, older_name: 'C.pdf', page: 1, changes, summary: ['x'] }],
}) as unknown as AnswerMessage

const words = { role: 'assistant', timestamp: new Date('2026-12-08T10:00:00Z') } as unknown as AnswerMessage

describe('comparedOnPlan', () => {
  it('draws the newest answer’s own comparison, and none once the chat has moved on', () => {
    expect(comparedOnPlan([answer(older(1)), answer(older(2))], NEWER, null)?.older.id).toBe(older(2))
    expect(comparedOnPlan([answer(older(1)), words], NEWER, null)).toBeNull()
  })

  it('draws an earlier comparison once it is picked', () => {
    const picked = comparisonKey(older(1), NEWER, 1)
    expect(comparedOnPlan([answer(older(1)), words], NEWER, picked)?.key).toBe(picked)
  })

  it('draws nothing on another document, or where nothing changed', () => {
    expect(comparedOnPlan([answer(older(1))], older(1), null)).toBeNull()
    expect(comparedOnPlan([answer(older(1), [])], NEWER, null)).toBeNull()
  })
})
