import { describe, expect, it } from 'vitest'
import { movedBorder, percentOf, roomFor, sharesOf } from './table-widths'

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

describe('the shares of a table its columns take', () => {
  it.each([
    [[300, 100], [75, 25]],
    [[1, 1, 1], [34, 33, 33]],
    [[640, 64, 64], [84, 8, 8]],
    [[2000, 10], [97, 3]],
    [[50, null, 50], [34, 33, 33]],
    [[20, 60, 20], [20, 60, 20]],
  ])('of %j are %j', (measured, shares) => {
    expect(sharesOf(measured)).toEqual(shares)
  })

  it('always add up to the whole table and stay as they are when taken again', () => {
    for (const measured of [[3, 500, 3, 3, 90], Array.from({ length: 33 }, (_, at) => at + 1), [0.1, 0.1, 70, 1200]]) {
      const shares = sharesOf(measured) ?? []
      expect(sum(shares)).toBe(100)
      expect(Math.min(...shares)).toBeGreaterThanOrEqual(3)
      expect(sharesOf(shares)).toEqual(shares)
    }
  })

  it('are left to the text where nobody set a width, in a single column and in more columns than fit', () => {
    expect(sharesOf([null, null])).toBeNull()
    expect(sharesOf([120])).toBeNull()
    expect(sharesOf(Array.from({ length: 34 }, () => 20))).toBeNull()
  })
})

describe('moving the border between two columns', () => {
  it('gives one what it takes from the other', () => {
    expect(movedBorder([200, 200, 200], 0, 50, 48)).toEqual([250, 150, 200])
    expect(movedBorder([200, 200, 200], 1, -50, 48)).toEqual([200, 150, 250])
  })

  it('stops where a column would become too narrow to read', () => {
    expect(movedBorder([200, 200], 0, 500, 48)).toEqual([352, 48])
    expect(movedBorder([200, 200], 0, -500, 48)).toEqual([48, 352])
    expect(movedBorder([30, 200], 0, -10, 48)).toEqual([30, 200])
  })
})

it('keeps the narrowest column readable on a narrow screen', () => {
  expect(percentOf([1, 3])).toEqual(['25%', '75%'])
  expect(roomFor([10, 90])).toBe('25rem')
  expect(roomFor([50, 50])).toBe('12rem')
  expect(roomFor([32, 16, 25, 27])).toBe('36rem')
  expect(roomFor([10, 18, 18, 18, 18, 18])).toBe('40rem')
})
