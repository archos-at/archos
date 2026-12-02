import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import type { FileItem } from '../file-types'
import type { FileShelf } from '../lib/file-shelf'
import { COMPLETION_BATCH_MS, useCompletionToast } from './use-completion-toast'

vi.mock('sonner', () => ({ toast: { success: vi.fn() } }))
import { toast } from 'sonner'

const file = (id: string, status: string): FileItem =>
  ({ id, filename: `${id}.pdf`, displayName: null, status, contentType: 'application/pdf', tags: null }) as unknown as FileItem

const SHELF = { source: 'project', messages: { ingestionComplete: (name: string) => `${name} is ready` } } as unknown as FileShelf

describe('useCompletionToast', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(toast.success).mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('names one file, then counts the next ones up in the same toast instead of stacking them', () => {
    const { rerender } = renderHook(({ files }) => useCompletionToast(files, SHELF), {
      initialProps: { files: [file('a', 'processing'), file('b', 'processing'), file('c', 'processing')] },
    })
    rerender({ files: [file('a', 'ready'), file('b', 'processing'), file('c', 'processing')] })
    rerender({ files: [file('a', 'ready'), file('b', 'ready'), file('c', 'ready')] })

    const calls = vi.mocked(toast.success).mock.calls as unknown as [string, { id: string }][]
    expect(calls[0]?.[0]).toBe('a.pdf is ready')
    expect(calls.at(-1)?.[0]).toMatch(/^3 files/)
    expect(new Set(calls.map(([, options]) => options.id)).size).toBe(1)
  })

  it('starts a new toast once a while has passed without another file finishing', () => {
    const { rerender } = renderHook(({ files }) => useCompletionToast(files, SHELF), {
      initialProps: { files: [file('a', 'processing'), file('b', 'processing')] },
    })
    rerender({ files: [file('a', 'ready'), file('b', 'processing')] })
    vi.advanceTimersByTime(COMPLETION_BATCH_MS + 1)
    rerender({ files: [file('a', 'ready'), file('b', 'ready')] })

    const calls = vi.mocked(toast.success).mock.calls as unknown as [string, { id: string }][]
    expect(calls.map(([message]) => message)).toEqual(['a.pdf is ready', 'b.pdf is ready'])
    expect(calls[0]?.[1].id).not.toBe(calls[1]?.[1].id)
  })
})
