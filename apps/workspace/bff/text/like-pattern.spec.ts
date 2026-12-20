/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { escapeLikePattern } from './like-pattern'

describe('escapeLikePattern', () => {
  it('makes %, _ and the backslash literal', () => {
    expect(escapeLikePattern('100 %')).toBe('100 \\%')
    expect(escapeLikePattern('WC_1')).toBe('WC\\_1')
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b')
  })

  it('escapes the backslash before the wildcards, so it cannot escape an escape', () => {
    expect(escapeLikePattern('\\%')).toBe('\\\\\\%')
  })
})
