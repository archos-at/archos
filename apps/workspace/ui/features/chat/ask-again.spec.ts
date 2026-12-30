import { beforeEach, describe, expect, it } from 'vitest'
import { askAgain, lastQuestionOf } from './ask-again'
import { useChatStore } from './store'
import type { ChatMessage } from './types'

const message = (over: Partial<ChatMessage>): ChatMessage => ({ id: 'm', role: 'user', messageType: 'user', content: 'Wie breit?', timestamp: new Date(0), ...over })

describe('lastQuestionOf', () => {
  it('is the newest question the person typed, not a colleague’s and not one sent automatically', () => {
    const messages = [
      message({ id: 'mine', authorUserId: 'me' }),
      message({ id: 'theirs', authorUserId: 'anna' }),
      message({ id: 'auto', sentAutomatically: true }),
      message({ id: 'answer', role: 'assistant', messageType: 'agent_response' }),
    ]
    expect(lastQuestionOf(messages, 'me')?.id).toBe('mine')
    expect(lastQuestionOf(messages.slice(1), 'me')).toBeUndefined()
  })
})

describe('askAgain', () => {
  const conversation = { id: 'c1', userId: 'me', title: '', messages: [], createdAt: new Date(0), updatedAt: new Date(0) }
  const answerExcerpt = { messageId: 'a1', text: 'mindestens 1,20 m' }
  beforeEach(() => useChatStore.setState({ currentConversation: conversation, composerDrafts: {}, composerExcerpt: null, composerPrefill: null }))

  it('takes the passage the question was about along', () => {
    askAgain({ content: 'Woher?', answerExcerpt })
    expect(useChatStore.getState().composerPrefill?.text).toBe('Woher?')
    expect(useChatStore.getState().composerExcerpt).toEqual({ ...answerExcerpt, conversationId: 'c1' })
  })

  it('leaves the passage of a draft alone', () => {
    useChatStore.setState({ composerDrafts: { c1: 'Schon geschrieben' } })
    askAgain({ content: 'Woher?', answerExcerpt })
    expect(useChatStore.getState().composerExcerpt).toBeNull()
  })
})
