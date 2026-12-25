import { describe, expect, it } from 'vitest'
import { withoutReplacedQuestions } from './replaced-questions'

type Message = Parameters<typeof withoutReplacedQuestions>[0][number]

const question = (id: string, replacesMessageId?: string): Message => ({
  id,
  messageType: 'user',
  content: 'Wie breit muss der Fluchtweg sein?',
  replacesMessageId,
})
const error = (id: string): Message => ({ id, messageType: 'error', content: '' })
const answer = (id: string, content = '1,20 m'): Message => ({ id, messageType: 'agent_response', content })
const shown = (messages: Message[]) => withoutReplacedQuestions(messages).map((message) => message.id)

describe('withoutReplacedQuestions', () => {
  it('shows a retried question once, without the attempt that failed', () => {
    expect(shown([question('q1'), error('e1'), question('q2', 'q1'), answer('a2')])).toEqual(['q2', 'a2'])
  })

  it('shows only the last of several retries', () => {
    expect(shown([question('q1'), error('e1'), question('q2', 'q1'), error('e2'), question('q3', 'q2')])).toEqual(['q3'])
  })

  it('keeps a question that was answered before it was asked again', () => {
    expect(shown([question('q1'), answer('a1'), error('e1'), question('q2', 'q1')])).toEqual(['q1', 'a1', 'e1', 'q2'])
  })

  it('keeps the same question typed twice on purpose', () => {
    expect(shown([question('q1'), answer('a1'), question('q2')])).toEqual(['q1', 'a1', 'q2'])
  })

  it('leaves the thread alone when the replaced question is not loaded', () => {
    expect(shown([question('q2', 'q1'), answer('a2')])).toEqual(['q2', 'a2'])
  })
})
