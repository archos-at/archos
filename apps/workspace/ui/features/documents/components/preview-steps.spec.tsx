import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import type { ReactNode } from 'react'
import type { FileItem } from '../file-types'
import { PreviewStepsProvider, usePreviewSteps, usePreviewStepsFor } from './preview-steps'

const file = (id: string, filename: string): FileItem =>
  ({ id, filename, displayName: null, createdAt: '2026-01-01T00:00:00Z', fileSize: 1, status: 'completed' }) as unknown as FileItem

const FILES = [file('p10', 'Plan 10.pdf'), file('p2', 'Plan 2.pdf'), file('p1', 'Plan 1.pdf')]
const BY_NAME = { key: 'name', direction: 'asc' } as const

describe('stepping through the open file’s folder', () => {
  it('goes to the neighbours in the order on screen, and offers nothing past either end', () => {
    const open = vi.fn()
    const { result, rerender } = renderHook(({ openId }) => usePreviewSteps(FILES, BY_NAME, openId, open), {
      initialProps: { openId: 'p2' as string | null },
    })
    result.current.previous?.()
    result.current.next?.()
    expect(open.mock.calls).toEqual([['p1'], ['p10']])

    rerender({ openId: 'p1' })
    expect(result.current.previous).toBeUndefined()
    rerender({ openId: 'p10' })
    expect(result.current.next).toBeUndefined()
  })

  it('gives the steps only to the preview of the file that is open', () => {
    const steps = { openId: 'p2', next: vi.fn() }
    const wrapper = ({ children }: { children: ReactNode }) => <PreviewStepsProvider steps={steps}>{children}</PreviewStepsProvider>
    expect(renderHook(() => usePreviewStepsFor('p2'), { wrapper }).result.current.next).toBe(steps.next)
    expect(renderHook(() => usePreviewStepsFor('p1'), { wrapper }).result.current.next).toBeUndefined()
  })
})
