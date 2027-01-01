import { expect, test } from 'vitest'
import { pullDismisses } from './sheet-pull'

test.each([
  ['pulled far and let go', 120, 0, true],
  ['flicked down', 20, 900, true],
  ['pulled a little', 40, 100, false],
  ['pulled far and pushed back up', 220, -2500, false],
])('a sheet %s', (_, offset, velocity, goes) => {
  expect(pullDismisses(offset, velocity)).toBe(goes)
})
