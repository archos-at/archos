import { describe, expect, it } from 'vitest'
import { resolveStageLayout } from './use-stage-layout'

describe('resolveStageLayout', () => {
  it.each([
    [false, false, 'desktop'],
    [true, false, 'phone'],
    [false, true, 'phone-landscape'],
    [true, true, 'phone-landscape'],
  ] as const)('phone=%s landscape=%s -> %s', (phone, landscape, expected) => {
    expect(resolveStageLayout(phone, landscape)).toBe(expected)
  })
})
