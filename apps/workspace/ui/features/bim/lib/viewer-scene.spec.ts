import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  observeViewerTheme,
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
