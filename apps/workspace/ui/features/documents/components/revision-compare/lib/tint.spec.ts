/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { MARK_INK, PAPER, PAPER_INK, contrastRatio } from './tint'

describe('the paper palette', () => {
  it('draws the boxes and the divider at 3:1 or more against the paper', () => {
    expect(contrastRatio(MARK_INK, PAPER)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(PAPER_INK, PAPER)).toBeGreaterThanOrEqual(3)
  })
})
