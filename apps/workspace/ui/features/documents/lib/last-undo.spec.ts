// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { takeLastUndo, undoAction } from './last-undo'

describe('the last undo, for Ctrl/Cmd+Z', () => {
  it('runs the latest toast’s undo once, whether from the key or the button', () => {
    const first = vi.fn()
    const second = vi.fn()
    undoAction('Undo', first)
    const button = undoAction('Undo', second)
    takeLastUndo()?.()
    button.onClick()
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
    expect(takeLastUndo()).toBeNull()
  })

  it('forgets an undo its button already ran', () => {
    const run = vi.fn()
    undoAction('Undo', run).onClick()
    expect(takeLastUndo()).toBeNull()
    expect(run).toHaveBeenCalledTimes(1)
  })
})
