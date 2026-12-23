import { describe, expect, it } from 'vitest'
import { computerOf } from './use-this-computer'

describe('which computer a page is on', () => {
  it.each([
    ['Win32', 0, 1080, 'windows'],
    ['Win32', 10, 800, 'windows'],
    ['MacIntel', 0, 900, 'macos'],
    ['MacIntel', 5, 1024, 'handheld'],
    ['iPhone', 5, 390, 'handheld'],
    ['Linux armv81', 5, 412, 'handheld'],
    ['Linux x86_64', 5, 390, 'handheld'],
  ])('reads %s with %i touch points and a screen of %i as %s', (platform, touchPoints, screenSide, computer) => {
    expect(computerOf(platform, touchPoints, screenSide)).toBe(computer)
  })
})
