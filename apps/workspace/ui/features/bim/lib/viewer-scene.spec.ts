import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OverlayTheme } from '@ifc-lite/renderer'
import {
  observeViewerTheme,
  SELECTION_INK,
  viewerOverlayTheme,
} from './viewer-scene'

describe('observeViewerTheme', () => {
  let deliver: (() => void) | null = null
  let disconnected = false

  class FakeObserver {
    constructor(private readonly callback: () => void) {
      deliver = () => this.callback()
    }
    observe(): void {}
    disconnect(): void {
      disconnected = true
      deliver = null
    }
  }

  beforeEach(() => {
    deliver = null
    disconnected = false
    vi.stubGlobal('MutationObserver', FakeObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.documentElement.classList.remove('dark')
  })

  it('reports a switch that happens under an open viewport', () => {
    const seen: string[] = []
    observeViewerTheme((theme) => seen.push(theme))

    document.documentElement.classList.add('dark')
    deliver?.()
    expect(seen).toEqual(['dark'])

    document.documentElement.classList.remove('dark')
    deliver?.()
    expect(seen).toEqual(['dark', 'light'])
  })

  it('stays quiet when the class changed but the theme did not', () => {
    const seen: string[] = []
    observeViewerTheme((theme) => seen.push(theme))

    deliver?.()
    deliver?.()
    expect(seen).toEqual([])
  })

  it('stops watching when the viewport goes away', () => {
    const seen: string[] = []
    const stop = observeViewerTheme((theme) => seen.push(theme))
    stop()

    expect(disconnected).toBe(true)
    document.documentElement.classList.add('dark')
    expect(seen).toEqual([])
  })
})

describe('the outline of the selected element', () => {
  const RENDERER_BLUE = [0.3, 0.62, 1]
  const BASE = { selection: [0.3, 0.6, 1, 1], overlayLine: [0, 0, 0, 1] } as unknown as OverlayTheme
  const inkOnPage = (value: string) =>
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => (name === '--ink' ? ` ${value}` : '') }))

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is drawn in the page’s --ink, in light and in dark, never the renderer blue', () => {
    inkOnPage('#0f0e0d')
    const light = viewerOverlayTheme(BASE, 'light')
    expect(light.selectionOutline).toEqual([15 / 255, 14 / 255, 13 / 255, 1])
    expect(light.selection).toEqual(SELECTION_INK.light)

    inkOnPage('#ebebea')
    const dark = viewerOverlayTheme(BASE, 'dark')
    expect(dark.selectionOutline).toEqual([235 / 255, 235 / 255, 234 / 255, 1])
    expect(dark.selection).toEqual(SELECTION_INK.dark)
    expect(dark.selectionOutline?.slice(0, 3)).not.toEqual(RENDERER_BLUE)
  })

  it('keeps to the neutral selection ink where the page names its ink in no hex', () => {
    inkOnPage('color-mix(in oklch, black, white)')
    expect(viewerOverlayTheme(BASE, 'dark').selectionOutline).toEqual(SELECTION_INK.dark)
  })
})
