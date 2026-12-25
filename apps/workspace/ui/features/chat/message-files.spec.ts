import { describe, expect, it } from 'vitest'
import { filesArrivedWith } from './message-files'

const file = (id: string, fileName: string) => ({ id, fileName })

describe('filesArrivedWith', () => {
  it('gives each message the files that were not in the chat before it', () => {
    const arrived = filesArrivedWith([
      { id: 'm1', messageFiles: [file('a', 'EG.pdf')] },
      { id: 'answer' },
      { id: 'm2', messageFiles: [file('a', 'EG.pdf'), file('b', 'OG.pdf')] },
      { id: 'm3', messageFiles: [file('a', 'EG.pdf'), file('b', 'OG.pdf')] },
    ])
    expect([...arrived]).toEqual([
      ['m1', [file('a', 'EG.pdf')]],
      ['m2', [file('b', 'OG.pdf')]],
    ])
  })

  it('knows a file again whose id changed when the page loaded', () => {
    const arrived = filesArrivedWith([
      { id: 'm1', messageFiles: [file('local-1', 'EG.pdf')] },
      { id: 'm2', messageFiles: [file('doc-1', 'EG.pdf')] },
    ])
    expect([...arrived.keys()]).toEqual(['m1'])
  })
})
