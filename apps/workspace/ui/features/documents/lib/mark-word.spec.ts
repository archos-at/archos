// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { markWordKey } from './mark-word'

describe('markWordKey', () => {
  it('calls every issue „Anmerkung“, whatever kind it was stored as, so the draft, the card and the pin say one word', () => {
    for (const kind of ['defect', 'question', 'hint'] as const) expect(markWordKey({ kind, shape: 'point' })).toBe('annotations.issue')
  })

  it('keeps a measurement and a change apart', () => {
    expect(markWordKey({ kind: 'defect', shape: 'polygon' })).toBe('annotations.measurement')
    expect(markWordKey({ kind: 'change', shape: 'region' })).toBe('annotations.kinds.change')
  })
})
