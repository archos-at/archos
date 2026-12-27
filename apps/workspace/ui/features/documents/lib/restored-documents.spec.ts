import { describe, expect, it, vi } from 'vitest'
import { documentsRestored, onDocumentsRestored } from './restored-documents'

describe('documents that came back from the bin', () => {
  it('are told to whoever lists files, until it stops listening', () => {
    const reload = vi.fn()
    const stop = onDocumentsRestored(reload)
    documentsRestored()
    expect(reload).toHaveBeenCalledTimes(1)
    stop()
    documentsRestored()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
