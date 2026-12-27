import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUndoableArchive } from './use-undoable-archive'

const settle = (): Promise<void> => act(async () => void (await Promise.resolve()))

const hideTab = (): void => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

describe('undo after the write was sent', () => {
  afterEach(() => vi.restoreAllMocks())

  const held = (archive: (id: string) => Promise<void | boolean> = async () => {}) => {
    const calls: string[] = []
    const hook = renderHook(() =>
      useUndoableArchive(
        async (id) => {
          calls.push(`archive ${id}`)
          return archive(id)
        },
        { takeBack: async (id) => void calls.push(`take back ${id}`) }
      )
    )
    act(() => hook.result.current.request('a'))
    return { ...hook, calls }
  }

  it('takes it back when the tab was hidden, once however often it is pressed', async () => {
    const { result, calls } = held()
    hideTab()
    act(() => result.current.undo('a'))
    act(() => result.current.undo('a'))
    await settle()
    expect(calls).toEqual(['archive a', 'take back a'])
  })

  it('takes it back when the page was left', async () => {
    const { result, calls, unmount } = held()
    unmount()
    result.current.undo('a')
    await settle()
    expect(calls).toEqual(['archive a', 'take back a'])
  })

  it('waits for the write to land before it takes it back', async () => {
    let land: () => void = () => {}
    const { result, calls } = held(() => new Promise<void>((resolve) => (land = resolve)))
    hideTab()
    act(() => result.current.undo('a'))
    await settle()
    expect(calls).toEqual(['archive a'])
    land()
    await settle()
    expect(calls).toEqual(['archive a', 'take back a'])
  })

  it('has nothing to take back when the write failed', async () => {
    const { result, calls } = held(async () => false)
    hideTab()
    act(() => result.current.undo('a'))
    await settle()
    expect(calls).toEqual(['archive a'])
  })
})
