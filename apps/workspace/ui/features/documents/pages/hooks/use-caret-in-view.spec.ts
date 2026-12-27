import { act, renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBlock, type BlockHost } from '../lib/page-blocks'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { roomForBar, useCaretInView } from './use-caret-in-view'

const VIEW = 600

let resized: () => void
let height: number
let width: number
let editor: Editor
let scrolled: number

const pointer = (coarse: boolean): void => void vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query.includes('coarse'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))

const standAt = (bottom: number): void => {
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ top: bottom - 20, bottom, left: 0, right: 0 })
}

beforeEach(() => {
  pointer(true)
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    run()
    return 0
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resized = run
      }
      observe(): void {}
      disconnect(): void {}
    }
  )
  height = VIEW
  width = 390
  const scroller = document.body.appendChild(document.createElement('div'))
  scroller.style.overflowY = 'auto'
  Object.defineProperty(scroller, 'clientHeight', { get: () => height })
  Object.defineProperty(scroller, 'clientWidth', { get: () => width })
  editor = new Editor({ element: scroller.appendChild(document.createElement('div')), extensions: PAGE_SCHEMA, content: '<p>eins</p><p>zwei</p>', editorProps: roomForBar() })
  editor.view.focus()
  scrolled = 0
  editor.on('transaction', ({ transaction }) => {
    if (transaction.scrolledIntoView) scrolled += 1
  })
})

afterEach(() => {
  editor.destroy()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const keyboardUp = (): void => {
  height = VIEW / 2
  resized()
}

describe('the caret on a phone', () => {
  it('is brought back into sight when the keyboard takes the part of the view it stood in', () => {
    standAt(VIEW - 40)
    renderHook(() => useCaretInView(editor))
    keyboardUp()
    expect(scrolled).toBe(1)
  })

  it('is left alone where the reader had scrolled away from it', () => {
    standAt(VIEW + 400)
    renderHook(() => useCaretInView(editor))
    keyboardUp()
    expect(scrolled).toBe(0)
  })

  it('stays in sight when the phone is turned, whichever way that makes the view grow', () => {
    renderHook(() => useCaretInView(editor))
    standAt(-20)
    width = 750
    height = VIEW + 100
    resized()
    expect(scrolled).toBe(1)
  })

  it('keeps its own line on screen in a view that is hardly higher than the bar', () => {
    renderHook(() => useCaretInView(editor))
    height = 96
    resized()
    const room = editor.view.someProp('scrollThreshold')
    expect(height - (typeof room === 'object' ? room.bottom : 0)).toBeGreaterThanOrEqual(24)
  })

  it('leaves the bar’s place when a tap puts it there, and nowhere else', () => {
    renderHook(() => useCaretInView(editor))
    standAt(VIEW / 2)
    act(() => void editor.commands.setTextSelection(8))
    expect(scrolled).toBe(0)
    standAt(VIEW - 40)
    act(() => void editor.commands.setTextSelection(2))
    expect(scrolled).toBe(1)
  })

  it('keeps room for the bar under a finger only', () => {
    expect(roomForBar().scrollThreshold).toMatchObject({ bottom: expect.any(Number) })
    pointer(false)
    expect(roomForBar()).toEqual({})
  })

  it('is scrolled to when the “/” menu turns its line into another block', () => {
    runBlock('heading1', editor, { from: 1, to: 1 }, {} as BlockHost)
    expect(editor.state.doc.firstChild?.type.name).toBe('heading')
    expect(scrolled).toBe(1)
  })
})
