import { act } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { Toaster } from './sonner'
import { afterUnheld, undoable, UNDO_MS } from './undo-toast'

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const undo = (): HTMLElement | null => screen.queryByRole('button', { name: 'Undo' })

describe('a message that offers undo', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    toast.dismiss()
    vi.useRealTimers()
  })

  it('stays its whole time, waits while the reader is on it, and holds back what it can still undo', async () => {
    render(<Toaster />)
    const commit = vi.fn()
    act(() => {
      toast('Moved', undoable('Undo', vi.fn()))
      afterUnheld(commit)
    })
    await pass(UNDO_MS - 1_000)
    act(() => undo()?.focus())
    await pass(UNDO_MS * 3)
    expect(undo()).toBeInTheDocument()
    expect(commit).not.toHaveBeenCalled()

    act(() => undo()?.blur())
    await pass(UNDO_MS + 1_000)
    expect(undo()).not.toBeInTheDocument()
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('never runs what was taken back', async () => {
    const commit = vi.fn()
    afterUnheld(commit)()
    await pass(UNDO_MS * 2)
    expect(commit).not.toHaveBeenCalled()
  })
})
