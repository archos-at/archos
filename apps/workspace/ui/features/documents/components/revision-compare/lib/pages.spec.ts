// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clampPage, pageSpan } from './pages'

describe('page arithmetic', () => {
  it('holds a page inside 1..count', () => {
    expect(clampPage(0, 5)).toBe(1)
    expect(clampPage(9, 5)).toBe(5)
    expect(clampPage(3, 5)).toBe(3)
    expect(clampPage(Number.NaN, 5)).toBe(1)
    expect(clampPage(4, 0)).toBe(1)
  })

  it('spans the longer of the two documents and says when they differ', () => {
    expect(pageSpan(3, 5)).toEqual({ count: 5, differs: true })
    expect(pageSpan(4, 4)).toEqual({ count: 4, differs: false })
    expect(pageSpan(0, 0)).toEqual({ count: 1, differs: false })
  })
})
