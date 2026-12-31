import { describe, expect, it } from 'vitest'
import { CARD_WIDTH, placeCard } from './review-overlay-geometry'

const width = 1000
const page = { width, height: 700 }
const beforeRail = { ...page, reach: 940 }

describe('where a card opens beside the tool rail', () => {
  it('turns to the other side when its own would reach under the rail', () => {
    const mark = { x: 0.48, y: 0.3, w: 0.04 }

    expect(placeCard(mark, page).placement).toBe('right')
    expect(placeCard(mark, beforeRail).placement).toBe('left')
  })

  it('hangs below, ending before the rail, when neither side has the room', () => {
    const anchor = placeCard({ x: 0.45, y: 0.3, w: 0.2, h: 0.1 }, { ...page, reach: 700 })

    expect(anchor.placement).toBe('below')
    expect(anchor.x * width + CARD_WIDTH).toBeLessThanOrEqual(700)
  })

  it('does not open left of a mark that lies past the rail', () => {
    const anchor = placeCard({ x: 0.98, y: 0.3, w: null }, beforeRail)

    expect(anchor.placement).toBe('below')
    expect(anchor.x * width + CARD_WIDTH).toBeLessThanOrEqual(940)
  })
})
