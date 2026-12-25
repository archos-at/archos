// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { compareRevisionHref } from './revision-compare-link'

describe('compareRevisionHref', () => {
  it('replaces an earlier comparison rather than adding a second', () => {
    expect(compareRevisionHref('/app/office-shelf?doc=b&compare=old', 'a')).toBe(
      '/app/office-shelf?doc=b&compare=a'
    )
  })
})
