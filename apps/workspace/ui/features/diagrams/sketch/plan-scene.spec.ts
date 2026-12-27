import { describe, expect, it } from 'vitest'
import { carriedTo, onPage, samePlace, scrollOn, standing, zoomOf } from './plan-scene'

describe('a skeleton on a page', () => {
  it('turns shares of the page height into the unit of the page width', () => {
    expect(onPage({ type: 'rectangle', x: 100, y: 500, width: 200, height: 100 }, 0.7, 0)).toMatchObject({ x: 100, y: 350, width: 200, height: 70 })
    expect(onPage({ type: 'arrow', x: 0, y: 0, points: [[0, 0], [10, 100]] }, 0.5, 0).points).toEqual([[0, 0], [10, 50]])
  })

  it('leaves a height nobody gave open, and keeps the same hand at every look', () => {
    const text = { type: 'text', x: 1, y: 2, text: 'a' }
    expect(onPage(text, 1, 3)).not.toHaveProperty('height')
    expect(onPage(text, 1, 3).seed).toBe(onPage(text, 1, 3).seed)
  })
})

describe('the canvas over a page', () => {
  const page = { left: 40, top: -300, width: 2230 }

  it('puts the scene point 0, 0 on the corner of the page and 1000 on its right edge', () => {
    const { zoom, scrollX, scrollY } = scrollOn(page)
    expect(scrollX * zoom).toBeCloseTo(page.left)
    expect(scrollY * zoom).toBeCloseTo(page.top)
    expect((1000 + scrollX) * zoom).toBeCloseTo(page.left + page.width)
    expect(zoomOf(page)).toBe(2.23)
  })

  it('carries what was painted to where the page went', () => {
    const [scale, , , , x, y] = (/\((.*)\)/.exec(carriedTo({ left: 10, top: 20, width: 500 }, { left: -30, top: 60, width: 1000 }))?.[1] ?? '').split(',').map(Number)
    expect([10 * scale + x, 20 * scale + y, 510 * scale + x]).toEqual([-30, 60, 970])
  })

  it('knows when the page did not move', () => {
    expect(samePlace(null, page)).toBe(false)
    expect(samePlace({ ...page }, page)).toBe(true)
    expect(samePlace({ ...page, top: 0 }, page)).toBe(false)
  })
})

it('leaves out what was erased', () => {
  expect(standing([{ isDeleted: true }, { isDeleted: false }])).toEqual([{ isDeleted: false }])
})
