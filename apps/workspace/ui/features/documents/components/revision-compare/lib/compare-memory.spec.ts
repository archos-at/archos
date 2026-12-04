import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMPARE_CHANGES_KEY,
  COMPARE_MODE_KEY,
  readChangesFolded,
  readChosenMode,
  rememberChangesFolded,
  rememberChosenMode,
} from './compare-memory'

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('what the compare view remembers per person', () => {
  it('remembers the view chosen by hand and ignores anything that is no view', () => {
    expect(readChosenMode()).toBeNull()
    rememberChosenMode('swipe')
    expect(readChosenMode()).toBe('swipe')
    window.localStorage.setItem(COMPARE_MODE_KEY, 'cinema')
    expect(readChosenMode()).toBeNull()
  })

  it('remembers whether the change list is folded, open by default', () => {
    expect(readChangesFolded()).toBe(false)
    rememberChangesFolded(true)
    expect(window.localStorage.getItem(COMPARE_CHANGES_KEY)).toBe('folded')
    expect(readChangesFolded()).toBe(true)
    rememberChangesFolded(false)
    expect(readChangesFolded()).toBe(false)
  })

  it('falls back quietly when the browser refuses storage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expect(() => rememberChosenMode('overlay')).not.toThrow()
    expect(() => rememberChangesFolded(true)).not.toThrow()
    expect(readChosenMode()).toBeNull()
    expect(readChangesFolded()).toBe(false)
  })
})
