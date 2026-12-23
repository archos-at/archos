import { describe, expect, test } from 'vitest'
import { arrowTarget, isArrowKey, type ArrowKey, type Box } from './arrow-target'

const box = (column: number, row: number, columns = 1): Box => ({
  left: column * 110,
  right: column * 110 + 100 + (columns - 1) * 110,
  top: row * 60,
  bottom: row * 60 + 50,
})

const FULL_ROW = [box(0, 0), box(1, 0), box(2, 0)]
const CARDS = [...FULL_ROW, box(0, 1), box(1, 1)]

describe('where an arrow key leads', () => {
  test.each<[string, number, ArrowKey, number | null]>([
    ['right', 0, 'ArrowRight', 1],
    ['left', 1, 'ArrowLeft', 0],
    ['down', 1, 'ArrowDown', 4],
    ['up', 3, 'ArrowUp', 0],
    ['down where the last row is short: to its nearest', 2, 'ArrowDown', 4],
    ['nowhere at the right edge', 2, 'ArrowRight', null],
    ['nowhere above the first row', 1, 'ArrowUp', null],
    ['nowhere below the last row', 4, 'ArrowDown', null],
  ])('%s', (_, from, key, to) => {
    const origin = CARDS[from]
    if (!origin) throw new Error('no such box')
    expect(arrowTarget(origin, CARDS, key)).toBe(to)
  })

  test('straight ahead comes before nearer but aside', () => {
    expect(arrowTarget(box(0, 0), [box(1, 1), box(0, 2)], 'ArrowDown')).toBe(1)
  })
})

test('only the four arrows are arrow keys', () => {
  expect(['ArrowUp', 'ArrowLeft', 'Enter', 'toString'].map(isArrowKey)).toEqual([true, true, false, false])
})
