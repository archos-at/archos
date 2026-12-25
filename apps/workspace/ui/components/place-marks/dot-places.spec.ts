import { describe, expect, it } from 'vitest'
import { DOT_HALF, edgeAt, edgeChoice, placeDots, roomFor, widthFor, type InkUnder } from './dot-places'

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

describe('on a narrow sheet', () => {
  it('takes a second line away from the place, never over it', () => {
    const sheet = { width: 200, height: 300 }
    const place = { left: 90, top: 120, width: 20, height: 20 }
    const [dot] = placeDots([place], sheet, bare, [260])
    const [top, bottom] = dot.grows === 'up' ? [dot.y - 30, dot.y + 13] : [dot.y - 13, dot.y + 30]
    expect(bottom <= place.top || top >= place.top + place.height).toBe(true)
  })
})

describe('short words', () => {
  it('stay on one line and on screen, even where that covers the drawing', () => {
    const crowded: InkUnder = () => 1
    const view = { left: 0, top: 0, ...SHEET }
    const words = 170
    for (const left of [2, 60, 190, 320, 378]) {
      const [dot] = placeDots([{ left, top: 100, width: 16, height: 16 }], SHEET, crowded, [words], [], view)
      expect(widthFor(words, roomFor(dot, dot.opens, view))).toBeGreaterThanOrEqual(words)
      const from = dot.opens === 'right' ? dot.x - 13 : dot.x + 13 - words
      expect(from).toBeGreaterThanOrEqual(0)
      expect(from + words).toBeLessThanOrEqual(SHEET.width)
    }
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

describe('at the edge of the view', () => {
  const view = { left: 100, top: 100, width: 300, height: 200 }

  it('stands at the nearest edge and points at the place', () => {
    const right = edgeAt(view, { x: 690, y: 150 }, { step: 0, inward: 0, opens: 'left' })
    expect(right).toMatchObject({ y: 150, towards: 0 })
    expect(right.x).toBeLessThan(400)
    expect(edgeAt(view, { x: 150, y: 690 }, { step: 0, inward: 0, opens: 'right' })).toMatchObject({ x: 150, towards: 90, grows: 'up' })
  })

  it('steps inwards where the edge itself is taken all along', () => {
    const taken: InkUnder = ({ y }, half) => (y - half < 130 ? 1 : 0)
    const { y } = edgeAt(view, { x: 180, y: 0 }, edgeChoice(view, { x: 180, y: 0 }, 250, taken))
    expect(y - 13).toBeGreaterThanOrEqual(130)
  })

  it('points straight up over its own words', () => {
    expect(edgeAt(view, { x: 600, y: 0 }, { step: -4, inward: 0, opens: 'right' }).towards).toBe(-90)
  })

  it('slides along the edge until its words clear what is drawn', () => {
    const name = { from: 140, to: 220 }
    const drawn: InkUnder = ({ x }, half) => (x + half > name.from && x - half < name.to ? 1 : 0)
    const choice = edgeChoice(view, { x: 180, y: 0 }, 100, drawn)
    const { x } = edgeAt(view, { x: 180, y: 0 }, choice)
    const [left, end] = choice.opens === 'right' ? [x - 13, x + 87] : [x - 87, x + 13]
    expect(left >= name.to || end <= name.from).toBe(true)
    expect(edgeChoice(view, { x: 180, y: 0 }, 100, bare)).toEqual({ step: 0, inward: 0, opens: 'right' })
    expect(edgeChoice(view, { x: 180, y: 0 }, 100, bare, choice)).toEqual(choice)
  })
})
