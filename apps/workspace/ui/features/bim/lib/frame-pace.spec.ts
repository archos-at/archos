// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { FramePace } from './frame-pace'

describe('FramePace', () => {
  it('summarises the gaps between frames drawn during one drag, once', () => {
    const pace = new FramePace(4)
    const times = [0, 16, 33, 50, 150]
    const summaries = times.map((now) => pace.note(now, true))
    expect(summaries.slice(0, 4)).toEqual([null, null, null, null])
    expect(summaries[4]).toEqual({ frames: 4, p50Ms: 17, p95Ms: 100, slowShare: 0.25 })
    expect(pace.note(166, true)).toBeNull()
  })

  it('does not count the pause between two drags or a frame drawn at rest', () => {
    const pace = new FramePace(2)
    expect(pace.note(0, true)).toBeNull()
    expect(pace.note(2000, true)).toBeNull()
    expect(pace.note(2010, false)).toBeNull()
    expect(pace.note(2020, true)).toBeNull()
    expect(pace.note(2036, true)).toBeNull()
    expect(pace.note(2052, true)).toEqual({ frames: 2, p50Ms: 16, p95Ms: 16, slowShare: 0 })
  })
})
