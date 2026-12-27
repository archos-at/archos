// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { measuresOn, startingWidthOf, viewDeviceOf } from './view-layout'

describe('the view layout: what the device decides', () => {
  it('tells a phone from a touch screen from a pointer', () => {
    expect(viewDeviceOf({ phone: true, coarse: true })).toBe('phone')
    expect(viewDeviceOf({ phone: false, coarse: true })).toBe('touch')
    expect(viewDeviceOf({ phone: false, coarse: false })).toBe('pointer')
  })

  it('measures everywhere but on a phone', () => {
    expect(measuresOn('phone')).toBe(false)
    expect(measuresOn('touch')).toBe(true)
    expect(measuresOn('pointer')).toBe(true)
  })

  it('guesses wide for a page and narrow beside the conversation until it has measured', () => {
    expect(startingWidthOf('page', 'pointer')).toBe('wide')
    expect(startingWidthOf('page', 'touch')).toBe('wide')
    expect(startingWidthOf('page', 'phone')).toBe('narrow')
    expect(startingWidthOf('beside', 'pointer')).toBe('narrow')
  })
})
