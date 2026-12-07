/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { MARK_INK, NEWER_INK, OLDER_INK, PAPER, PAPER_INK, contrastRatio } from './tint'

describe('the paper palette', () => {
  it('draws the boxes and the divider at 3:1 or more against the paper', () => {
    expect(contrastRatio(MARK_INK, PAPER)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(PAPER_INK, PAPER)).toBeGreaterThanOrEqual(3)
  })

  it('keeps the box colour apart from both overlay inks', () => {
    expect(MARK_INK).not.toEqual(NEWER_INK)
    expect(MARK_INK).not.toEqual(OLDER_INK)
    expect(contrastRatio(MARK_INK, OLDER_INK)).toBeGreaterThan(1.3)
  })
})
