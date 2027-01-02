import { describe, expect, it } from 'vitest'
import { takenOutBefore } from './taken-out-before'
import { cadChangeProposalSchema, type CadChangeRow } from './wire'

const FIRE = 'Fire'
const guidAt = (at: number) => `aaaaaaaa-0000-4000-8000-${String(at).padStart(12, '0')}`
const row = (at: number, over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: guidAt(at), type: 'Wall', elementId: `W-${at}`, story: 2, action: 'set', field: FIRE, before: null, after: 'EI 90', ...over,
})
const asked = (line: Record<string, unknown>) => cadChangeProposalSchema.parse({ title: 'x', sets: [{ property: FIRE, value: 'EI 90', ...line }] })
const search = asked({ types: ['Wall'], stories: [2] })

describe('what the person took out of an earlier change', () => {
  it('counts how often the same value of the same element was taken out', () => {
    const earlier = [[row(1)], [row(1), row(2, { after: 'EI 30' })]]
    expect(takenOutBefore(search, [row(1), row(2)], earlier)).toEqual([{ guid: guidAt(1), elementId: 'W-1', wanted: 'EI 90', times: 2 }])
  })

  it('is recalled only where a search found the element again, not where the request names it', () => {
    for (const line of [{ guids: [guidAt(1)] }, { selected: true }]) expect(takenOutBefore(asked(line), [row(1)], [[row(1)]])).toEqual([])
  })

  it('is not recalled for an element that a step of the change names', () => {
    const deleted = row(1, { action: 'delete', field: null, after: null })
    const steps = cadChangeProposalSchema.parse({ title: 'x', steps: [{ command: 'elements_delete_elements', params: {} }] })
    expect(takenOutBefore(steps, [deleted], [[deleted]])).toEqual([])
  })

  it('names the element as it is called now', () => {
    expect(takenOutBefore(search, [row(1, { elementId: 'W-99' })], [[row(1)]])).toMatchObject([{ elementId: 'W-99' }])
  })
})
