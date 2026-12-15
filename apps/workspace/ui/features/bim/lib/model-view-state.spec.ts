import { describe, expect, it } from 'vitest'
import { back } from '@/features/documents'
import { modelViewOf, type ModelViewFacts } from './model-view-state'

const resting: ModelViewFacts = {
  measuring: false,
  pending: false,
  details: false,
  properties: false,
  marks: { open: false, draft: false, mark: false },
  selected: false,
}

describe('the model view state', () => {
  it('has nothing to close at rest', () => {
    expect(modelViewOf(resting)).toEqual({ tool: null, wait: null, layers: [] })
  })

  it('steps back from the measure tool first, then the open panels, then the selection', () => {
    const state = modelViewOf({
      measuring: true,
      pending: true,
      details: true,
      properties: true,
      marks: { open: true, draft: true, mark: true },
      boxed: true,
      selected: true,
    })
    expect(state.layers).toEqual(['tool', 'details', 'properties', 'draft', 'mark', 'marks', 'box', 'selection'])
    expect(back(state)).toBe('tool')
  })

  it('removes the box before letting go of the selection it was drawn around', () => {
    expect(back(modelViewOf({ ...resting, boxed: true, selected: true }))).toBe('box')
  })

  it('waits for the first point, then the second, while measuring', () => {
    expect(modelViewOf({ ...resting, measuring: true })).toMatchObject({ tool: 'measure', wait: 'first' })
    expect(modelViewOf({ ...resting, measuring: true, pending: true })).toMatchObject({ tool: 'measure', wait: 'second' })
  })

  it('keeps a mark draft open only while the marks panel is', () => {
    expect(modelViewOf({ ...resting, marks: { open: false, draft: true, mark: true } }).layers).toEqual([])
    expect(modelViewOf({ ...resting, marks: { open: true, draft: false, mark: true } }).layers).toEqual(['mark', 'marks'])
  })
})
