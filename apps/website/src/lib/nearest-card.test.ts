import { describe, expect, test } from 'bun:test'
import { nearestCard } from './nearest-card'

const starts = [0, 1000, 2000]

describe('the card a gallery shows', () => {
  test('is the one whose start lies closest to the scroll position', () => {
    expect(nearestCard(starts, 0)).toBe(0)
    expect(nearestCard(starts, 480)).toBe(0)
    expect(nearestCard(starts, 520)).toBe(1)
    expect(nearestCard(starts, 1000)).toBe(1)
  })

  test('stays inside the row when the scroll bounces past an end', () => {
    expect(nearestCard(starts, -80)).toBe(0)
    expect(nearestCard(starts, 2200)).toBe(2)
  })
})
