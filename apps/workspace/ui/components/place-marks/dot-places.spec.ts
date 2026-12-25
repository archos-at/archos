import { describe, expect, it } from 'vitest'
import { DOT_HALF, edgeOf, placeDots, roomFor, type InkUnder } from './dot-places'

const SHEET = { width: 400, height: 300 }
const BOX = { left: 150, top: 100, width: 100, height: 80 }
const bare: InkUnder = () => 0

describe('placeDots', () => {
  it('stands above its place while nothing is drawn there', () => {
    const [dot] = placeDots([BOX], SHEET, bare)
    expect(dot.x).toBe(200)
    expect(dot.y).toBeLessThan(BOX.top - DOT_HALF)
  })

  it('moves off what is drawn above', () => {
    const [dot] = placeDots([BOX], SHEET, ({ y }) => (y < BOX.top ? 0.4 : 0))
    expect(dot.y).toBeGreaterThanOrEqual(BOX.top)
  })

  it('stays on the sheet and clear of the dots before it', () => {
    const corner = { left: 0, top: 0, width: 30, height: 20 }
    const [first, second] = placeDots([corner, corner], SHEET, bare)
    for (const { x, y } of [first, second]) {
      expect(x).toBeGreaterThanOrEqual(DOT_HALF)
      expect(y).toBeGreaterThanOrEqual(DOT_HALF)
    }
    expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThanOrEqual(DOT_HALF * 2)
  })

  it('opens its words to the side that has room, and off the drawing', () => {
    const [free] = placeDots([BOX], SHEET, bare, [150])
    const [atEdge] = placeDots([{ ...BOX, left: 290 }], SHEET, bare, [150])
    const [drawnRight] = placeDots([BOX], SHEET, ({ x, y }) => (x > 215 && y < BOX.top ? 0.4 : 0), [150])
    expect(free.opens).toBe('right')
    expect(atEdge.opens).toBe('left')
    expect(drawnRight.opens).toBe('left')
  })

  it('opens no words over another dot', () => {
    const near = { left: 262, top: 60, width: 20, height: 120 }
    const [first, second] = placeDots([BOX, near], SHEET, bare, [150, 150])
    const covers = (from: typeof first, dot: typeof first): boolean => {
      const [left, right] = from.opens === 'right' ? [from.x - 13, from.x + 137] : [from.x - 137, from.x + 13]
      return dot.x + DOT_HALF > left && dot.x - DOT_HALF < right && Math.abs(dot.y - from.y) < 13 + DOT_HALF
    }
    expect(covers(first, second)).toBe(false)
    expect(covers(second, first)).toBe(false)
  })

  it('stays where it stood while another spot is hardly better', () => {
    const [before] = placeDots([BOX], SHEET, ({ x, y }) => (x > 215 && y < BOX.top ? 0.4 : 0), [150])
    const [after] = placeDots([BOX], SHEET, bare, [150], [before])
    expect(after).toEqual(before)
  })

  it('opens its words inside the part of the sheet on screen', () => {
    const view = { left: 0, top: 0, width: 260, height: 300 }
    const [dot] = placeDots([BOX], SHEET, bare, [150], [], view)
    expect(dot.opens).toBe('left')
    expect(roomFor(dot, 'left', view)).toBeGreaterThanOrEqual(150)
  })
})

describe('beside the tools', () => {
  it('opens its words away from the tools at their height, and freely above them', () => {
    const view = { left: 0, top: 0, width: 400, height: 300, tools: { left: 330, top: 60, width: 60, height: 60 } }
    const [beside] = placeDots([BOX], SHEET, bare, [150], [], view)
    const [below] = placeDots([{ ...BOX, top: 200 }], SHEET, bare, [150], [], view)
    expect(beside.opens).toBe('left')
    expect(below.opens).toBe('right')
  })
})

describe('edgeOf', () => {
  it('stands at the nearest edge of the view and points at the place', () => {
    const view = { left: 100, top: 100, width: 200, height: 100 }
    const right = edgeOf(view, { x: 390, y: 150 })
    expect(right).toMatchObject({ y: 150, towards: 0, opens: 'left' })
    expect(right.x).toBeLessThan(300)
    expect(edgeOf(view, { x: 150, y: 290 })).toMatchObject({ x: 150, towards: 90, opens: 'right' })
  })
})
