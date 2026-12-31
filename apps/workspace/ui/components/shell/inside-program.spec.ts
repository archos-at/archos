import { act, renderHook } from '@/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openBeside, useInsideProgram, useNewTabsInTheBrowser } from './inside-program'

describe('useInsideProgram', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('notices the bridge the add-on hands over after the page has loaded', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useInsideProgram())
    expect(result.current).toBe(false)
    vi.stubGlobal('CadHost', {})
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe(true)
  })
})

describe('openBeside', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('opens a tab, or the person\'s browser inside the program', () => {
    const open = vi.fn()
    const openInBrowser = vi.fn(() => Promise.resolve(true))
    vi.stubGlobal('open', open)
    openBeside('/app/projects/p1/files?doc=d1')
    expect(open).toHaveBeenCalledExactlyOnceWith('/app/projects/p1/files?doc=d1', '_blank', 'noopener')
    vi.stubGlobal('CadHost', { openInBrowser })
    openBeside(`${window.location.origin}/app/projects/p1/files?doc=d1#x`)
    expect(openInBrowser).toHaveBeenCalledExactlyOnceWith('/app/projects/p1/files?doc=d1#x')
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('useNewTabsInTheBrowser', () => {
  const press = (attributes: Record<string, string>): boolean => {
    const link = Object.assign(document.createElement('a'), { textContent: 'x' })
    for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value)
    document.body.append(link)
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(event)
    link.remove()
    return event.defaultPrevented
  }

  afterEach(() => vi.unstubAllGlobals())

  it('hands a page of ours that wants a second tab to the browser, inside the program only', () => {
    const openInBrowser = vi.fn(() => Promise.resolve(true))
    renderHook(() => useNewTabsInTheBrowser())
    expect(press({ href: '/app/files?q=a#b', target: '_blank' })).toBe(false)
    vi.stubGlobal('CadHost', { openInBrowser })
    expect(press({ href: '/app/files?q=a#b', target: '_blank' })).toBe(true)
    expect(openInBrowser).toHaveBeenCalledExactlyOnceWith('/app/files?q=a#b')
    expect(press({ href: '/app/files' })).toBe(false)
    expect(press({ href: 'https://www.ris.bka.gv.at/x', target: '_blank' })).toBe(false)
    expect(press({ href: '/file', target: '_blank', download: '' })).toBe(false)
    expect(openInBrowser).toHaveBeenCalledTimes(1)
  })
})
