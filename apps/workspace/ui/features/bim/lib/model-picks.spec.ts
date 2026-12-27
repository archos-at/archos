// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { NO_PICKS, gatherPicks, togglePick } from './model-picks'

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

describe('gatherPicks', () => {
  it('adds a marquee to the selected component', () => {
    const step = gatherPicks(NO_PICKS, 5, [7, 8])
    expect([...step.picks]).toEqual([5, 7, 8])
    expect(step.selected).toBe(5)
  })

  it('selects the first one when nothing was selected', () => {
    expect(gatherPicks(NO_PICKS, null, [7, 8]).selected).toBe(7)
  })

  it('is a plain selection when it gathers one component', () => {
    expect(gatherPicks(NO_PICKS, null, [7])).toEqual({ picks: NO_PICKS, selected: 7 })
  })

  it('leaves the picks alone when the marquee caught nothing', () => {
    const picks = new Set([1, 2])
    expect(gatherPicks(picks, 1, [])).toEqual({ picks, selected: 1 })
  })
})
