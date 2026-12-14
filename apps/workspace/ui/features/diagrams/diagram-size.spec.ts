/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { viewBoxWidth } from './diagram-size'

describe('the width a diagram is shown at', () => {
  it('reads the viewBox width, offsets and all', () => {
    expect(viewBoxWidth('<svg width="100%" viewBox="100 -57 1390 467.6">')).toBe(1390)
    expect(viewBoxWidth('<svg width="100%">')).toBeNull()
  })
})
