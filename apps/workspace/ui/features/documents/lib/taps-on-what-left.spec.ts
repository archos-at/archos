import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tapsOnWhatLeft } from './taps-on-what-left'

const tap = (x: number, y: number) => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))

describe('quick taps where something pressed just stood', () => {
  const drawing = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    drawing.mockClear()
    document.body.addEventListener('click', drawing)
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
    document.body.removeEventListener('click', drawing)
  })

  it('still mean it and never reach the drawing, while taps elsewhere do', () => {
    const again = vi.fn()
    tapsOnWhatLeft({ clientX: 100, clientY: 100, detail: 1 }, again)
    tap(110, 95)
    expect([again.mock.calls.length, drawing.mock.calls.length]).toEqual([1, 0])
    tap(300, 300)
    expect([again.mock.calls.length, drawing.mock.calls.length]).toEqual([1, 1])
  })

  it('mean the drawing again once the hand has rested', () => {
    const again = vi.fn()
    tapsOnWhatLeft({ clientX: 100, clientY: 100, detail: 1 }, again)
    vi.advanceTimersByTime(500)
    tap(100, 100)
    expect([again.mock.calls.length, drawing.mock.calls.length]).toEqual([0, 1])
  })

  it('leave the drawing alone after a press on the keyboard', () => {
    const again = vi.fn()
    tapsOnWhatLeft({ clientX: 0, clientY: 0, detail: 0 }, again)
    tap(0, 0)
    expect([again.mock.calls.length, drawing.mock.calls.length]).toEqual([0, 1])
  })
})
