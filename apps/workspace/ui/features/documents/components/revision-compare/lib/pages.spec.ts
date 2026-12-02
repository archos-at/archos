import { describe, expect, it } from 'vitest'
import { clampPage, clampZoom, commonStage, fitScale, hasPage, isFitZoom, largestView, MAX_ZOOM, MIN_ZOOM, nextZoom, pageSpan, SIDE_BY_SIDE_SHARE, sideArrangement } from './pages'

describe('page arithmetic', () => {
  it('holds a page inside 1..count', () => {
    expect(clampPage(0, 5)).toBe(1)
    expect(clampPage(9, 5)).toBe(5)
    expect(clampPage(3, 5)).toBe(3)
    expect(clampPage(Number.NaN, 5)).toBe(1)
    expect(clampPage(4, 0)).toBe(1)
  })

  it('spans the longer of the two documents and says when they differ', () => {
    expect(pageSpan(3, 5)).toEqual({ count: 5, differs: true })
    expect(pageSpan(4, 4)).toEqual({ count: 4, differs: false })
    expect(pageSpan(0, 0)).toEqual({ count: 1, differs: false })
  })

  it('knows when a shorter document has no such page', () => {
    expect(hasPage(2, 2)).toBe(true)
    expect(hasPage(2, 3)).toBe(false)
    expect(hasPage(2, 0)).toBe(false)
  })

  it('fits both pages into one box at one scale', () => {
    const stage = commonStage([
      { width: 840, height: 594 },
      { width: 595, height: 842 },
    ])
    expect(stage).toEqual({ width: 840, height: 842 })
    expect(commonStage([])).toBeNull()
    expect(fitScale({ width: 420 }, { width: 840, height: 842 }, 1)).toBe(0.5)
    expect(fitScale({ width: 420 }, { width: 840, height: 842 }, 2)).toBe(1)
    expect(fitScale({ width: 0 }, { width: 840, height: 842 }, 1)).toBe(0)
  })

  it('fits the whole sheet when the height is known, and the width alone when it is not', () => {
    const stage = { width: 840, height: 594 }
    expect(fitScale({ width: 1680, height: 297 }, stage, 1)).toBe(0.5)
    expect(fitScale({ width: 420, height: 2000 }, stage, 1)).toBe(0.5)
    expect(fitScale({ width: 420, height: 0 }, stage, 1)).toBe(0.5)
  })

  it('walks the zoom ladder without leaving it', () => {
    expect(nextZoom(1, 1)).toBe(1.5)
    expect(nextZoom(1, -1)).toBe(0.75)
    expect(nextZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM)
    expect(nextZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM)
    expect(MAX_ZOOM).toBe(16)
    expect(2.5 * 0.43 * MAX_ZOOM).toBeGreaterThanOrEqual(16)
  })

  it('steps from between two rungs to the nearer one in that direction', () => {
    expect(nextZoom(1.2, 1)).toBe(1.5)
    expect(nextZoom(1.2, -1)).toBe(1)
  })

  it('clamps a free zoom and calls the fit by name', () => {
    expect(clampZoom(40)).toBe(MAX_ZOOM)
    expect(clampZoom(0.1)).toBe(MIN_ZOOM)
    expect(clampZoom(Number.NaN)).toBe(1)
    expect(isFitZoom(1.004)).toBe(true)
    expect(isFitZoom(1.5)).toBe(false)
  })
})

describe('sideArrangement', () => {
  const chrome = { gap: 8, label: 28, padding: 8 }

  it('puts a landscape plan side by side on a wide desk, at the largest scale both width and height allow', () => {
    const laid = sideArrangement({ width: 1088, height: 698 }, { width: 840, height: 594 }, chrome)
    expect(laid.direction).toBe('columns')
    expect(laid.scale).toBeCloseTo((1088 - 8) / 2 / 840 - 16 / 840, 5)
  })

  it('stacks a landscape plan on a tall screen, where rows show it larger', () => {
    const laid = sideArrangement({ width: 390, height: 844 }, { width: 840, height: 594 }, chrome)
    expect(laid.direction).toBe('rows')
    expect(laid.scale).toBeCloseTo((390 - 16) / 840, 5)
  })

  it('puts a long strip one above the other even on a desk', () => {
    expect(sideArrangement({ width: 1088, height: 698 }, { width: 2400, height: 400 }, chrome).direction).toBe('rows')
  })

  it('has nothing to fit before the area or the page is known', () => {
    expect(sideArrangement({ width: 0, height: 0 }, { width: 840, height: 594 }, chrome).scale).toBe(0)
    expect(sideArrangement({ width: 800, height: 600 }, null, chrome).scale).toBe(0)
  })
})

describe('largestView', () => {
  const chrome = { gap: 8, label: 28, padding: 8 }
  const a3 = { width: 1191, height: 842 }

  it('opens a landscape A3 overlaid on a desk, where one sheet is half again as large as two side by side', () => {
    const choice = largestView({ width: 1359, height: 722 }, a3, chrome, 'overlay')
    expect(choice?.mode).toBe('overlay')
    expect(choice?.side.direction).toBe('columns')
    expect(choice!.side.scale / choice!.single).toBeLessThan(SIDE_BY_SIDE_SHARE)
  })

  it('opens a portrait sheet side by side, where both stand nearly as large as one', () => {
    const choice = largestView({ width: 1359, height: 722 }, { width: 842, height: 1191 }, chrome, 'overlay')
    expect(choice?.mode).toBe('side')
    expect(choice?.side.direction).toBe('columns')
  })

  it('stacks a long strip and opens it side by side when the rows keep it nearly as large', () => {
    const choice = largestView({ width: 1359, height: 722 }, { width: 2400, height: 400 }, chrome, 'overlay')
    expect(choice?.mode).toBe('side')
    expect(choice?.side.direction).toBe('rows')
  })

  it('opens the single view the caller names when one sheet wins', () => {
    expect(largestView({ width: 1359, height: 722 }, a3, chrome, 'swipe')?.mode).toBe('swipe')
  })

  it('decides nothing before the area has both sides and the page is known', () => {
    expect(largestView({ width: 1000, height: 0 }, a3, chrome, 'overlay')).toBeNull()
    expect(largestView({ width: 1000, height: 700 }, null, chrome, 'overlay')).toBeNull()
  })
})
