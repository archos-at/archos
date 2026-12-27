import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import type { FileItem } from '../file-types'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { previewStepsOf, usePreviewWalk } from './preview-steps'

const file = (id: string): FileItem => ({ id, filename: `${id}.pdf` }) as unknown as FileItem
const FILES = [file('p1'), file('p2'), file('p10')]

afterEach(() => useFilePreviewStore.setState({ walk: null, steppedTo: null }))

describe('stepping through the files on screen', () => {
  it('goes to the neighbours in the order on screen, and offers nothing past either end', () => {
    const open = vi.fn()
    const walk = { files: FILES, complete: true, open }
    const middle = previewStepsOf(walk, 'p2')
    middle?.previous?.()
    middle?.next?.()
    expect(open.mock.calls).toEqual([['p1'], ['p10']])
    expect(middle).toMatchObject({ position: 2, total: 3 })
    expect(previewStepsOf(walk, 'p1')?.previous).toBeUndefined()
    expect(previewStepsOf(walk, 'p10')?.next).toBeUndefined()
  })

  it('offers no steps for a file the list does not hold', () => {
    expect(previewStepsOf({ files: FILES, complete: true, open: vi.fn() }, 'elsewhere')).toBeNull()
    expect(previewStepsOf(null, 'p1')).toBeNull()
  })

  it('claims no total while pages of the folder are still unread, and reads the next one at the last file', () => {
    const more = { hasMore: true, moreError: false, loadMore: vi.fn() }
    const open = vi.fn()
    const { rerender, unmount } = renderHook(({ openId, moreError }) => usePreviewWalk(FILES, openId, open, { ...more, moreError }), {
      initialProps: { openId: 'p2', moreError: false },
    })
    expect(previewStepsOf(useFilePreviewStore.getState().walk, 'p2')?.total).toBeNull()
    expect(more.loadMore).not.toHaveBeenCalled()

    rerender({ openId: 'p10', moreError: false })
    expect(more.loadMore).toHaveBeenCalledTimes(1)
    rerender({ openId: 'p10', moreError: true })
    expect(more.loadMore).toHaveBeenCalledTimes(1)

    unmount()
    expect(useFilePreviewStore.getState().walk).toBeNull()
  })
})
