// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { WIDE_VIEW_MIN_PX, measuresOn, startingWidthOf, viewDeviceOf, viewWidthOf } from './view-layout'

describe('the view layout: one rule on width, one on the device', () => {
  it('is wide from its own width on, whatever holds it', () => {
    expect(viewWidthOf(WIDE_VIEW_MIN_PX - 1)).toBe('narrow')
    expect(viewWidthOf(WIDE_VIEW_MIN_PX)).toBe('wide')
    expect(viewWidthOf(280)).toBe('narrow')
    expect(viewWidthOf(960)).toBe('wide')
  })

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
