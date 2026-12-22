import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChunkReloadGuard, isChunkLoadError } from './chunk-reload-guard'

const RELOAD_TS_KEY = 'chunk-reload-ts'

function dispatchError(error: unknown): void {
  const event = new Event('error') as ErrorEvent
  Object.defineProperty(event, 'error', { configurable: true, value: error })
  window.dispatchEvent(event)
}

function dispatchRejection(reason: unknown): void {
  const event = new Event('unhandledrejection') as PromiseRejectionEvent
  Object.defineProperty(event, 'reason', { configurable: true, value: reason })
  window.dispatchEvent(event)
}

const CHUNK_ERROR = { name: 'ChunkLoadError', message: 'Loading chunk 42 failed.' }

describe('isChunkLoadError', () => {
  it('matches ChunkLoadError by name (webpack) — the rolling-deploy case', () => {
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 42 failed.' })).toBe(true)
  })

  it('matches JS chunk load-failure messages', () => {
    expect(isChunkLoadError({ message: 'Loading chunk 5 failed.' })).toBe(true)
  })

  it('does NOT match unrelated errors', () => {
    expect(isChunkLoadError(new Error('Network request failed'))).toBe(false)
    expect(isChunkLoadError({ name: 'TypeError', message: 'x is not a function' })).toBe(false)
  })

  it('is safe on null / undefined / non-error values', () => {
    expect(isChunkLoadError(null)).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
    expect(isChunkLoadError('a string')).toBe(false)
  })
})

describe('ChunkReloadGuard', () => {
  let reloadCount = 0

  beforeEach(() => {
    window.sessionStorage.clear()
    reloadCount = 0
    vi.spyOn(window.location, 'reload').mockImplementation(() => {
      reloadCount += 1
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reloads once on a chunk-load `error` event during a rollout', () => {
    render(<ChunkReloadGuard />)

    dispatchError(CHUNK_ERROR)

    expect(reloadCount).toBe(1)
    expect(window.sessionStorage.getItem(RELOAD_TS_KEY)).not.toBeNull()
  })

  it('reloads on a failed dynamic import surfaced as an unhandled rejection', () => {
    render(<ChunkReloadGuard />)

    dispatchRejection({ message: 'Failed to fetch dynamically imported module: /_next/x.js' })

    expect(reloadCount).toBe(1)
  })

  it('ignores unrelated errors', () => {
    render(<ChunkReloadGuard />)

    dispatchError(new Error('Network request failed'))
    dispatchRejection(new Error('Something else'))

    expect(reloadCount).toBe(0)
  })

  it('is loop-safe: a second chunk error within the min gap does not reload again', () => {
    render(<ChunkReloadGuard />)

    dispatchError(CHUNK_ERROR)
    dispatchError(CHUNK_ERROR)

    expect(reloadCount).toBe(1)
  })

  it('reloads again once the min gap has elapsed', () => {
    window.sessionStorage.setItem(RELOAD_TS_KEY, String(Date.now() - 20_000))
    render(<ChunkReloadGuard />)

    dispatchError(CHUNK_ERROR)

    expect(reloadCount).toBe(1)
  })

  it('waits for the connection before reloading, so a chunk lost offline does not replace the page with the browser error page', () => {
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    render(<ChunkReloadGuard />)

    dispatchError(CHUNK_ERROR)
    dispatchRejection({ message: 'Failed to fetch dynamically imported module: /_next/x.js' })
    expect(reloadCount).toBe(0)

    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('online'))
    expect(reloadCount).toBe(1)
  })
})
