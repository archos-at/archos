/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
import { ownsUnansweredTurnIn } from './turn-ownership'

const asked = (authorUserId: string): ChatMessage => ({
  id: 'q', role: 'user', content: 'Frage', timestamp: new Date(), messageType: 'user', authorUserId,
})
const prompt = (isPromptResponded: boolean): ChatMessage => ({
  id: 'p', role: 'assistant', content: 'Welche?', timestamp: new Date(), messageType: 'prompt', promptId: 'int-1', isPromptResponded,
})
const answer: ChatMessage = { id: 'a', role: 'assistant', content: 'Nord.', timestamp: new Date(), messageType: 'agent_response' }

describe('ownsUnansweredTurnIn', () => {
  it('holds for the asker while the reply to a prompt is being worked on, not for a colleague', () => {
    expect(ownsUnansweredTurnIn([asked('anna'), prompt(true)], 'anna')).toBe(true)
    expect(ownsUnansweredTurnIn([asked('anna'), prompt(true)], 'ben')).toBe(false)
  })

  it('holds while a prompt is open and ends with the answer', () => {
    expect(ownsUnansweredTurnIn([asked('anna'), prompt(false)], 'ben')).toBe(true)
    expect(ownsUnansweredTurnIn([asked('anna'), prompt(true), answer], 'anna')).toBe(false)
  })
})
