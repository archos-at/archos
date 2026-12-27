// @vitest-environment node
import type { KeyboardEvent } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createDictationShortcut, isDictationShortcut } from './shortcut'

function key(init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    code: 'Space',
    key: ' ',
    shiftKey: true,
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    repeat: false,
    preventDefault: vi.fn(),
    ...init,
  } as unknown as KeyboardEvent
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the dictation shortcut', () => {
  test('is Ctrl or Cmd with Shift and Space, and nothing else', () => {
    expect(isDictationShortcut(key())).toBe(true)
    expect(isDictationShortcut(key({ ctrlKey: false, metaKey: true }))).toBe(true)
    expect(isDictationShortcut(key({ shiftKey: false }))).toBe(false)
    expect(isDictationShortcut(key({ altKey: true }))).toBe(false)
    expect(isDictationShortcut(key({ ctrlKey: false }))).toBe(false)
    expect(isDictationShortcut(key({ code: 'KeyD', key: 'D' }))).toBe(false)
  })

  test('presses once, ignores the key repeating, and reports how long it was held', () => {
    const target = { toggle: vi.fn(), release: vi.fn() }
    const shortcut = createDictationShortcut(() => target)
    const down = key()

    expect(shortcut.onKeyDown(down)).toBe(true)
    expect(down.preventDefault).toHaveBeenCalled()
    shortcut.onKeyDown(key({ repeat: true }))
    vi.advanceTimersByTime(800)
    shortcut.onKeyUp(key())

    expect(target.toggle).toHaveBeenCalledTimes(1)
    expect(target.release).toHaveBeenCalledTimes(1)
    expect(target.release.mock.calls[0][0]).toBeGreaterThanOrEqual(800)
  })

  test('leaves every other key to the composer', () => {
    const target = { toggle: vi.fn(), release: vi.fn() }
    const shortcut = createDictationShortcut(() => target)
    expect(shortcut.onKeyDown(key({ ctrlKey: false, shiftKey: false }))).toBe(false)
    shortcut.onKeyUp(key())
    expect(target.toggle).not.toHaveBeenCalled()
    expect(target.release).not.toHaveBeenCalled()
  })
})
