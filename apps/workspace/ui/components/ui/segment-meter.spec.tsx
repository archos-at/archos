import { describe, expect, it } from 'vitest'

import { segmentEnds } from './segment-meter'

describe('segmentEnds', () => {
  it('ends each segment at its cumulative share, the last at exactly the track end', () => {
    expect(segmentEnds([1, 1, 2])).toEqual([0.25, 0.5, 1])
  })
})
