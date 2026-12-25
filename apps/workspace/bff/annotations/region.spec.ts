import { describe, expect, it } from 'vitest'
import { regionAround } from './region'

describe('regionAround', () => {
  it('keeps a region, and makes a point a small box around it on its page', () => {
    expect(regionAround({ page: 3, x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toEqual({ page: 3, x: 0.1, y: 0.2, w: 0.3, h: 0.4 })
    expect(regionAround({ page: 1, x: 0.5, y: 0.5, w: null, h: null })).toEqual({ page: 1, x: 0.46, y: 0.46, w: 0.08, h: 0.08 })
    expect(regionAround({ page: 1, x: 0.99, y: 0.01 })).toEqual({ page: 1, x: 0.92, y: 0, w: 0.08, h: 0.08 })
  })
})
