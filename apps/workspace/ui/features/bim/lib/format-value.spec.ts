// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { formatMeasure, formatMetresIn, formatPropertyValue } from './format-value'
import { formatElevation } from './model-index'

describe('numbers that round to zero', () => {
  it('lose their minus sign', () => {
    expect(formatMetresIn(-0.001, 'de-AT')).toBe('0,00')
    expect(formatMeasure(-0.004, 'm²', 'de-AT')).toBe('0 m²')
    expect(formatPropertyValue(-0.0001, 'de-AT')).toBe('0')
    expect(formatElevation({ elevation: -0.001 }, 'de-AT')).toBe('0 m')
  })

  it('keep it when they are negative after rounding', () => {
    expect(formatMetresIn(-0.5, 'de-AT')).toBe('-0,50')
    expect(formatElevation({ elevation: -2.5 }, 'de-AT')).toBe('-2,5 m')
  })
})
