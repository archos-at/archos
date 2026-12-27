import { describe, expect, it } from 'vitest'
import { placeWithRoom, sideWithRoom } from './finding-dots'

describe('sideWithRoom', () => {
  it('opens to the right as long as the label fits there', () => {
    expect(sideWithRoom({ left: 400, right: 260 }, 240, 'right')).toBe('right')
  })
  it('opens to the left before a label would run under the panel', () => {
    expect(sideWithRoom({ left: 400, right: 250 }, 240, 'right')).toBe('left')
  })
  it('keeps an open label where it is while it fits', () => {
    expect(sideWithRoom({ left: 400, right: 400 }, 240, 'left')).toBe('left')
  })
})

describe('placeWithRoom', () => {
  it('narrows a label that fits on neither side to the wider one', () => {
    expect(placeWithRoom({ left: 200, right: 180 }, 300, 'right')).toEqual({ opens: 'left', room: 188 })
    expect(placeWithRoom({ left: 200, right: 400 }, 300, 'right')).toEqual({ opens: 'right' })
  })
})
