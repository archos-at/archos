import { describe, expect, it } from 'vitest'
import { NO_PICKS, togglePick } from './model-picks'

describe('togglePick', () => {
  it('starts the set from the selected component and selects the one added', () => {
    const step = togglePick(NO_PICKS, 1, 2)
    expect([...step.picks]).toEqual([1, 2])
    expect(step.selected).toBe(2)
  })

  it('with nothing selected, one shift-click is a plain selection', () => {
    expect(togglePick(NO_PICKS, null, 7)).toEqual({ picks: NO_PICKS, selected: 7 })
  })

  it('takes a picked component out again, and the selection moves to one still picked', () => {
    const step = togglePick(new Set([1, 2, 3]), 3, 3)
    expect([...step.picks]).toEqual([1, 2])
    expect(step.selected).toBe(2)
  })

  it('keeps the selection when another pick leaves', () => {
    expect(togglePick(new Set([1, 2, 3]), 3, 1).selected).toBe(3)
  })

  it('falls back to a plain selection when one pick is left', () => {
    expect(togglePick(new Set([1, 2]), 2, 2)).toEqual({ picks: NO_PICKS, selected: 1 })
  })
})
