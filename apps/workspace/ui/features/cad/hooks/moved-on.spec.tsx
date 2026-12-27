import { describe, expect, it } from 'vitest'
import { changeMovedOn } from './moved-on'

describe('what an answer put in the model, moved on', () => {
  it('counts a change as moved on once it is no longer waiting: carried out, closed, or undone', () => {
    expect(changeMovedOn({ status: 'previewed', revertedBy: null })).toBe(false)
    for (const status of ['applying', 'applied', 'superseded', 'dismissed', 'withdrawn'] as const) {
      expect(changeMovedOn({ status, revertedBy: null })).toBe(true)
    }
    expect(changeMovedOn({ status: 'previewed', revertedBy: 'change-2' })).toBe(true)
  })
})
