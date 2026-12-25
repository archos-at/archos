import { describe, expect, it } from 'vitest'
import { CALLS_FOR_DAYS, chatAttentionOf, type LastSaid } from './chat-attention'

const NOW = Date.UTC(2026, 11, 24)
const ago = (days: number): Date => new Date(NOW - days * 86_400_000)
const last = (over: Partial<LastSaid> = {}): LastSaid => ({
  messageId: 'm-9',
  saidAt: ago(1),
  role: 'assistant',
  messageType: 'agent_response',
  openPrompt: false,
  promptFor: null,
  read: { at: ago(2), messageId: 'm-8' },
  ...over,
})
const attention = (over: Partial<LastSaid> = {}) => chatAttentionOf(last(over), 'me', NOW)

describe('how a listed chat stands towards the person who lists it', () => {
  it('an answer said after they last read lies there unread, and a broken one as failed', () => {
    expect(attention()).toMatchObject({ messageId: 'm-9', waits: false, unread: 'answered' })
    expect(attention({ messageType: 'error' })?.unread).toBe('failed')
  })

  it('it is read once their mark stands on it or after it, and what they wrote themselves always is', () => {
    expect(attention({ read: { at: ago(2), messageId: 'm-9' } })?.unread).toBeNull()
    expect(attention({ read: { at: ago(0.5), messageId: 'm-10' } })?.unread).toBeNull()
    expect(attention({ role: 'user', messageType: 'user' })?.unread).toBeNull()
  })

  it('says nothing of unread where nobody kept how far they read', () => {
    expect(attention({ read: null })).not.toHaveProperty('unread')
  })

  it('a question waits for the one it is for, or for anyone when it names nobody, read or not', () => {
    const question = { messageType: 'prompt', openPrompt: true, read: { at: ago(0), messageId: 'm-9' } }
    expect(attention(question)?.waits).toBe(true)
    expect(attention({ ...question, promptFor: 'me' })?.waits).toBe(true)
    expect(attention({ ...question, promptFor: 'colleague' })?.waits).toBe(false)
  })

  it('stops calling once two weeks have gone by', () => {
    expect(attention({ saidAt: ago(CALLS_FOR_DAYS - 0.1), openPrompt: true })?.waits).toBe(true)
    expect(attention({ saidAt: ago(CALLS_FOR_DAYS), openPrompt: true })).toBeNull()
  })
})
