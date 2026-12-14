/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import {
  captureFrameOptions,
  screenshotFilename,
} from './viewer-performance'

describe('the frame behind a screenshot', () => {
  it('turns every shortcut off', () => {
    const options = captureFrameOptions()
    expect(options.contributionCull).toBeUndefined()
    expect(options.lod).toBeUndefined()
  })

  it('rebuilds evicted geometry first', () => {
    expect(captureFrameOptions().restoreEvictedForCapture).toBe(true)
  })

  it('tells the renderer this frame is neither mid-gesture nor mid-load', () => {
    expect(captureFrameOptions().isInteracting).toBe(false)
    expect(captureFrameOptions().isStreaming).toBe(false)
  })
})

describe('what a captured view is called', () => {
  const when = new Date(2026, 7, 11, 9, 5, 3)

  it('distinguishes four captures taken in one sitting', () => {
    const first = screenshotFilename('a.ifc', new Date(2026, 7, 11, 9, 5, 3))
    const second = screenshotFilename('a.ifc', new Date(2026, 7, 11, 9, 5, 41))
    expect(first).not.toBe(second)
  })

  it('keeps letters a filesystem and a reader can both handle', () => {
    expect(screenshotFilename('Grundriss OG/Rev 2.ifc', when)).toBe(
      'Grundriss-OG-Rev-2-20260811-090503.png'
    )
    expect(screenshotFilename('Bürogebäude.ifc', when)).toContain('Bürogebäude')
  })
})
