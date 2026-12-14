import { renderHook } from '@testing-library/react'
import { describe, test, expect, vi } from 'vitest'
import { useEscapeKey } from './use-escape-key'

describe('useEscapeKey', () => {
  test('respects defaultPrevented (nested handler already handled it)', () => {
    const onEscape = vi.fn()
    renderHook(() => useEscapeKey(true, onEscape))

    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    event.preventDefault()
    window.dispatchEvent(event)
    expect(onEscape).not.toHaveBeenCalled()
  })
})
