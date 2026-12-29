/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { patternsFor } from './server-copies'

describe('many names in few patterns', () => {
  it('writes one name as it is and several as a choice, each once', () => {
    expect(patternsFor(['S-101.pdf'])).toEqual(['S-101.pdf'])
    expect(patternsFor(['a.pdf', 'b.pdf', 'a.pdf'])).toEqual(['{a.pdf,b.pdf}'])
    expect(patternsFor([])).toEqual([])
  })

  it('lets nothing in a name mean something', () => {
    expect(patternsFor(['Plan [alt], {1}*.pdf'])).toEqual(['Plan ?alt?? ?1??.pdf'])
  })

  it('asks for a thousand names in patterns the wire takes, and leaves none out', () => {
    const names = Array.from({ length: 1000 }, (_, at) => `2024_017 Lindengasse Schnitt ${at}.pdf`)
    const patterns = patternsFor(names)
    expect(patterns.every((pattern) => pattern.length <= 1000)).toBe(true)
    expect(patterns.flatMap((pattern) => pattern.slice(1, -1).split(','))).toEqual(names)
  })
})
