import { afterEach, describe, expect, it, vi } from 'vitest'
import {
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
