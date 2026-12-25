/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '@/lib/html-views/theme'
import { APART_INK, MARK_INK, PAPER, PAPER_INK, type Rgb } from './tint'

const hex = (rgb: Rgb): string => `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`

describe('the paper palette', () => {
  it('draws the boxes and the divider at 3:1 or more against the paper', () => {
    expect(contrastRatio(hex(MARK_INK), hex(PAPER))).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(hex(APART_INK), hex(PAPER))).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(hex(PAPER_INK), hex(PAPER))).toBeGreaterThanOrEqual(3)
  })
})
