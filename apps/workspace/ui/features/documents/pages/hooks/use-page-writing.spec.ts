import { describe, expect, it } from 'vitest'
import { textBeforeAgent } from './use-page-writing'

describe('what is marked on a page the agent wrote on', () => {
  it('is measured against what stood there before', () => {
    expect(textBeforeAgent({ standing: 'agent_edit', baseMarkdown: 'Der Bau beginnt im Mai.\n' })).toBe('Der Bau beginnt im Mai.\n')
  })

  it.each([
    ['the agent wrote the whole page', { standing: 'agent_edit', baseMarkdown: '\n' }],
    ['the page was never settled before', { standing: 'agent_edit', baseMarkdown: null }],
    ['a person wrote it', { standing: 'typing', baseMarkdown: 'Der Bau beginnt im Mai.\n' }],
  ] as const)('is nothing when %s', (_, page) => {
    expect(textBeforeAgent(page)).toBeNull()
  })
})
