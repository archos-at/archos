import { expect, test } from 'vitest'
import { waitBefore } from './waiting.ts'

const range = (attempt: number, atLeastMs?: number) => [0, 1].map((chance) => waitBefore(attempt, atLeastMs, () => chance))

test('the longest pause is twenty seconds, half of it at random', () => {
  expect(range(0)).toEqual([500, 1_000])
  expect(range(3)).toEqual([4_000, 8_000])
  for (const attempt of [5, 30, 10_000]) expect(range(attempt)).toEqual([10_000, 20_000])
})

test('a time the workspace names is kept, spread out and never longer', () => {
  expect(range(0, 2_000)).toEqual([2_000, 4_000])
  expect(range(30, 2_000)).toEqual([2_000, 20_000])
  expect(range(0, 3_600_000)).toEqual([10_000, 20_000])
})
