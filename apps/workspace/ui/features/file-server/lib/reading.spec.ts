import { describe, expect, it } from 'vitest'
import { minutesLeft } from './reading'

const MINUTE = 60_000
const after = (minutes: number, waiting: number): number | null => minutesLeft({ waiting: 10_000, at: 0 }, { waiting, at: minutes * MINUTE })

describe('how long the reading still takes', () => {
  it.each([
    [0.5, 9_000, null],
    [5, 10_000, null],
    [5, 10_400, null],
    [2, 9_000, 20],
    [2, 5_100, 5],
    [1, 9_950, 240],
  ])('after %d minutes with %d files left is %j minutes', (minutes, waiting, left) => {
    expect(after(minutes, waiting)).toBe(left)
  })
})
