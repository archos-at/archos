import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useConnectionPresence } from './use-connection-presence'

const router = vi.hoisted(() => ({ holdsAJump: false }))
vi.mock('next/offline', () => ({ useOffline: () => router.holdsAJump }))

let onlineValue = true

function setOnline(value: boolean, event: 'online' | 'offline'): void {
  onlineValue = value
  window.dispatchEvent(new Event(event))
}

beforeEach(() => {
  onlineValue = true
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => onlineValue,
  })
})

afterEach(() => {
  router.holdsAJump = false
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useConnectionPresence — navigator.onLine transitions', () => {
  test('returns to connected when connectivity is restored', () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }))
    const { result } = renderHook(() =>
      useConnectionPresence({ debounceMs: 100 }),
    )

    act(() => {
      setOnline(false, 'offline')
      vi.advanceTimersByTime(100)
    })
    expect(result.current).toBe('offline')

    act(() => {
      setOnline(true, 'online')
      vi.advanceTimersByTime(100)
    })
    expect(result.current).toBe('connected')
  })
})

describe('useConnectionPresence — health ping', () => {
  test('reports reconnecting when the health ping fails while online', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))

    const { result } = renderHook(() =>
      useConnectionPresence({ debounceMs: 0, pingIntervalMs: 100_000 }),
    )

    await waitFor(() => expect(result.current).toBe('reconnecting'))
  })

  test('stays connected when the health ping succeeds', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() =>
      useConnectionPresence({ debounceMs: 0, pingIntervalMs: 100_000 }),
    )

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(result.current).toBe('connected')
  })

  test('does not ping while offline', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    onlineValue = false

    renderHook(() => useConnectionPresence({ debounceMs: 0, pingIntervalMs: 100_000 }))

    await act(async () => {
      await Promise.resolve()
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('useConnectionPresence — a jump that cannot load', () => {
  test('asks the server at once when a jump is held, and again when it is let go', async () => {
    const ping = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', ping)
    const { result, rerender } = renderHook(() => useConnectionPresence({ debounceMs: 0, pingIntervalMs: 100_000 }))
    await waitFor(() => expect(ping).toHaveBeenCalledTimes(1))

    ping.mockRejectedValue(new TypeError('Failed to fetch'))
    router.holdsAJump = true
    rerender()
    await waitFor(() => expect(result.current).toBe('reconnecting'))

    ping.mockResolvedValue({ ok: true })
    router.holdsAJump = false
    rerender()
    await waitFor(() => expect(result.current).toBe('connected'))
  })
})
