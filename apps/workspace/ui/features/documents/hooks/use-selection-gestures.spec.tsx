import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createPortal } from 'react-dom'
import { fireEvent, render, screen } from '@/test-utils'
import { rangeBetween, useSelectionGestures, type GestureSelection } from './use-selection-gestures'

const IDS = ['a', 'b', 'c', 'd', 'e']
const KEYS = ['document:a', 'document:b', 'folder:c', 'document:d', 'document:e']

function Harness({ selection, openId = null }: { selection: GestureSelection; openId?: string | null }) {
  const gestures = useSelectionGestures(selection, openId)
  return (
    <div ref={gestures.ref} {...gestures.handlers} data-testid="pane">
      {gestures.overlay}
      {IDS.map((id, index) => (
        <button
          key={id}
          type="button"
          data-select-key={KEYS[index]}
          ref={(node) => {
            if (node) node.getBoundingClientRect = () => ({ left: 0, right: 100, top: index * 50, bottom: index * 50 + 40, width: 100, height: 40, x: 0, y: index * 50, toJSON: () => ({}) })
          }}
        >
          {id}
        </button>
      ))}
    </div>
  )
}

function Picking({ openId = null, onReplace = () => undefined }: { openId?: string | null; onReplace?: GestureSelection['onReplace'] }) {
  const [picked, setPicked] = useState<GestureSelection['selectedKeys']>(new Set())
  const replace: GestureSelection['onReplace'] = (keys) => {
    onReplace(keys)
    setPicked(new Set(keys))
  }
  return (
    <>
      <button type="button" onClick={() => replace(['document:a', 'document:b', 'folder:c', 'document:d', 'document:e'])}>
        all
      </button>
      <Harness openId={openId} selection={{ active: picked.size > 0, selectedKeys: picked, onReplace: replace, onClear: () => replace([]) }} />
    </>
  )
}

const idle = (onReplace = vi.fn()): GestureSelection => ({ active: false, selectedKeys: new Set(), onReplace })

describe('selecting files like in Finder or Explorer (useSelectionGestures)', () => {
  it('takes the range between two ids in the order on screen, either direction', () => {
    expect(rangeBetween(IDS, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(IDS, 'd', 'b')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(IDS, 'x', 'b')).toEqual(['b'])
  })

  it('Shift-click selects from the open file to the clicked one, without opening it', () => {
    const onReplace = vi.fn()
    const opened = vi.fn()
    render(
      <div onClick={opened}>
        <Harness selection={idle(onReplace)} openId="b" />
      </div>
    )
    fireEvent.click(screen.getByText('d'), { shiftKey: true })
    expect(onReplace).toHaveBeenCalledWith(['document:b', 'folder:c', 'document:d'])
    expect(opened).not.toHaveBeenCalled()
  })

  it('Shift-click while selecting extends from the last clicked file and keeps what was picked', () => {
    const onReplace = vi.fn()
    const { rerender } = render(<Harness selection={{ active: true, selectedKeys: new Set(['document:e']), onReplace }} />)
    fireEvent.click(screen.getByText('a'))
    rerender(<Harness selection={{ active: true, selectedKeys: new Set(['document:a', 'document:e']), onReplace }} />)
    fireEvent.click(screen.getByText('c'), { shiftKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'document:e', 'document:b', 'folder:c'])
  })

  it('a second Shift-click shortens the range, from the same start and over the earlier picks', () => {
    const onReplace = vi.fn()
    render(<Picking onReplace={onReplace} />)
    fireEvent.click(screen.getByText('e'), { ctrlKey: true })
    fireEvent.click(screen.getByText('a'), { ctrlKey: true })
    fireEvent.click(screen.getByText('c'), { shiftKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:e', 'document:a', 'document:b', 'folder:c'])
    fireEvent.click(screen.getByText('b'), { shiftKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:e', 'document:a', 'document:b'])
  })

  it('a Shift-click after „Alle auswählen“ keeps what that picked', () => {
    const onReplace = vi.fn()
    render(<Picking onReplace={onReplace} openId="a" />)
    fireEvent.click(screen.getByText('c'), { shiftKey: true })
    fireEvent.click(screen.getByText('all'))
    fireEvent.click(screen.getByText('b'), { shiftKey: true })
    expect(onReplace.mock.lastCall?.[0]).toHaveLength(5)
  })

  it('Shift+Arrow and Shift-click work on one range', () => {
    const onReplace = vi.fn()
    render(<Picking onReplace={onReplace} openId="a" />)
    fireEvent.click(screen.getByText('d'), { shiftKey: true })
    screen.getByText('c').focus()
    fireEvent.keyDown(screen.getByText('d'), { key: 'ArrowUp', shiftKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'document:b', 'folder:c'])
  })

  it('Escape ends the selection wherever the focus went, and leaves it to an open menu or a field', () => {
    const onClear = vi.fn()
    const selection: GestureSelection = { active: true, selectedKeys: new Set(['document:a']), onReplace: vi.fn(), onClear }
    const view = (menu: boolean) => (
      <>
        <button type="button">header</button>
        <input aria-label="search" />
        {menu && <div role="menu" />}
        <Harness selection={selection} />
      </>
    )
    const { rerender } = render(view(true))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    rerender(view(false))
    fireEvent.keyDown(screen.getByLabelText('search'), { key: 'Escape' })
    expect(onClear).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent.keyDown(screen.getByText('header'), { key: 'Escape' })
    expect(onClear).toHaveBeenCalledTimes(2)
  })

  it('Ctrl- or Cmd-click adds a file, and a second one takes it out again', () => {
    const onReplace = vi.fn()
    render(<Harness selection={{ active: true, selectedKeys: new Set(['document:a']), onReplace }} />)
    fireEvent.click(screen.getByText('c'), { metaKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'folder:c'])
    fireEvent.click(screen.getByText('a'), { ctrlKey: true })
    expect(onReplace).toHaveBeenLastCalledWith([])
  })

  it('Ctrl-click on a folder takes it into the selection instead of opening it', () => {
    const onReplace = vi.fn()
    const opened = vi.fn()
    render(
      <div onClick={opened}>
        <Harness selection={{ active: true, selectedKeys: new Set(['document:a']), onReplace }} />
      </div>
    )
    fireEvent.click(screen.getByText('c'), { ctrlKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'folder:c'])
    expect(opened).not.toHaveBeenCalled()
  })

  it('a plain click is left to the file, which opens it', () => {
    const onReplace = vi.fn()
    render(<Harness selection={idle(onReplace)} />)
    fireEvent.click(screen.getByText('c'))
    expect(onReplace).not.toHaveBeenCalled()
  })

  it('dragging over empty space draws a box and selects every file it touches', () => {
    const onReplace = vi.fn()
    render(<Harness selection={idle(onReplace)} />)
    fireEvent.pointerDown(screen.getByTestId('pane'), { pointerType: 'mouse', button: 0, clientX: 150, clientY: 60 })
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 50, clientY: 140 })
    expect(screen.getByTestId('selection-lasso')).toBeInTheDocument()
    expect(onReplace).toHaveBeenLastCalledWith(['document:b', 'folder:c'])
    fireEvent.pointerUp(window)
    expect(screen.queryByTestId('selection-lasso')).not.toBeInTheDocument()
  })

  it('a press on a file, or a touch, never starts a box: the file stays draggable and the page scrollable', () => {
    const onReplace = vi.fn()
    render(<Harness selection={idle(onReplace)} />)
    fireEvent.pointerDown(screen.getByText('a'), { pointerType: 'mouse', button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(window, { clientX: 50, clientY: 140 })
    fireEvent.pointerUp(window)
    fireEvent.pointerDown(screen.getByTestId('pane'), { pointerType: 'touch', button: 0, clientX: 150, clientY: 60 })
    fireEvent.pointerMove(window, { clientX: 50, clientY: 140 })
    fireEvent.pointerUp(window)
    expect(onReplace).not.toHaveBeenCalled()
  })

  it('Ctrl-click with a file open selects both, as in Finder', () => {
    const onReplace = vi.fn()
    render(<Harness selection={idle(onReplace)} openId="b" />)
    fireEvent.click(screen.getByText('d'), { ctrlKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:b', 'document:d'])
  })

  it('Escape and a click on empty space clear the selection; Ctrl+A selects every file', () => {
    const onReplace = vi.fn()
    const onClear = vi.fn()
    render(<Harness selection={{ active: true, selectedKeys: new Set(['document:a']), onReplace, onClear }} />)
    fireEvent.keyDown(screen.getByText('a'), { key: 'a', ctrlKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(KEYS)
    fireEvent.keyDown(screen.getByText('a'), { key: 'Escape' })
    expect(onClear).toHaveBeenCalledTimes(1)
    fireEvent.pointerDown(screen.getByTestId('pane'), { pointerType: 'mouse', button: 0, clientX: 150, clientY: 60 })
    fireEvent.pointerUp(window)
    expect(onClear).toHaveBeenCalledTimes(2)
  })

  it('Ctrl+A goes through the whole-folder select-all when the pane has one', () => {
    const onSelectAll = vi.fn()
    const onReplace = vi.fn()
    render(<Harness selection={{ active: false, selectedKeys: new Set(), onReplace, onSelectAll }} />)
    fireEvent.keyDown(screen.getByText('a'), { key: 'a', ctrlKey: true })
    expect(onSelectAll).toHaveBeenCalledTimes(1)
    expect(onReplace).not.toHaveBeenCalled()
  })

  it('Delete, or Cmd+Backspace on a Mac, deletes a selection of two or more; one file is left to its own menu', () => {
    const onDelete = vi.fn()
    const { rerender } = render(
      <Harness selection={{ active: true, selectedKeys: new Set(['document:a', 'document:b'] as const), onReplace: vi.fn(), onDelete }} />
    )
    fireEvent.keyDown(screen.getByText('a'), { key: 'Delete' })
    fireEvent.keyDown(screen.getByText('a'), { key: 'Backspace', metaKey: true })
    expect(onDelete).toHaveBeenCalledTimes(2)
    rerender(<Harness selection={{ active: true, selectedKeys: new Set(['document:a'] as const), onReplace: vi.fn(), onDelete }} />)
    fireEvent.keyDown(screen.getByText('a'), { key: 'Delete' })
    expect(onDelete).toHaveBeenCalledTimes(2)
  })

  it('Shift+Arrow extends the selection from where it started, and shrinks it again on the way back', () => {
    const onReplace = vi.fn()
    render(<Picking onReplace={onReplace} />)
    const press = (from: string, to: string) => {
      screen.getByText(to).focus()
      fireEvent.keyDown(screen.getByText(from), { key: 'ArrowDown', shiftKey: true })
    }
    press('a', 'b')
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'document:b'])
    press('b', 'c')
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'document:b', 'folder:c'])
    press('c', 'b')
    expect(onReplace).toHaveBeenLastCalledWith(['document:a', 'document:b'])
  })

  it('Ctrl/Cmd+X cuts the picked items in their order on screen, or the focused one when none is picked', () => {
    const onCut = vi.fn()
    const { rerender } = render(
      <Harness selection={{ active: true, selectedKeys: new Set(['document:d', 'document:a'] as const), onReplace: vi.fn(), onCut }} />
    )
    fireEvent.keyDown(screen.getByText('b'), { key: 'x', ctrlKey: true })
    expect(onCut).toHaveBeenLastCalledWith(['document:a', 'document:d'])
    rerender(<Harness selection={{ active: false, selectedKeys: new Set(), onReplace: vi.fn(), onCut }} />)
    fireEvent.keyDown(screen.getByText('c'), { key: 'x', metaKey: true })
    expect(onCut).toHaveBeenLastCalledWith(['folder:c'])
  })

  it('Ctrl/Cmd+C copies the picked items, and leaves Ctrl+C to the page while text is selected', () => {
    const onCopy = vi.fn()
    const onCut = vi.fn()
    render(
      <Harness selection={{ active: true, selectedKeys: new Set(['document:d', 'document:a'] as const), onReplace: vi.fn(), onCut, onCopy }} />
    )
    fireEvent.keyDown(screen.getByText('b'), { key: 'c', metaKey: true })
    expect(onCopy).toHaveBeenLastCalledWith(['document:a', 'document:d'])
    expect(onCut).not.toHaveBeenCalled()

    const range = document.createRange()
    range.selectNodeContents(screen.getByText('b'))
    window.getSelection()?.addRange(range)
    fireEvent.keyDown(screen.getByText('b'), { key: 'c', ctrlKey: true })
    expect(onCopy).toHaveBeenCalledTimes(1)
    window.getSelection()?.removeAllRanges()
  })

  it('ignores keys from a dialog the pane renders into a portal', () => {
    const onReplace = vi.fn()
    const onClear = vi.fn()
    function WithDialog() {
      const gestures = useSelectionGestures({ active: true, selectedKeys: new Set(['document:a'] as const), onReplace, onClear }, null)
      return (
        <div ref={gestures.ref} {...gestures.handlers}>
          <button type="button" data-select-key="document:a">a</button>
          {createPortal(<div role="dialog"><button type="button">Cancel</button></div>, document.body)}
        </div>
      )
    }
    render(<WithDialog />)
    fireEvent.keyDown(screen.getByText('Cancel'), { key: 'a', ctrlKey: true })
    fireEvent.keyDown(screen.getByText('Cancel'), { key: 'Escape' })
    expect(onReplace).not.toHaveBeenCalled()
    expect(onClear).not.toHaveBeenCalled()
  })

  it('Ctrl+A in a text field selects its text, not the files', () => {
    const onReplace = vi.fn()
    function WithField() {
      const gestures = useSelectionGestures({ active: false, selectedKeys: new Set(), onReplace }, null)
      return (
        <div ref={gestures.ref} {...gestures.handlers}>
          <input aria-label="name" />
          <button type="button" data-select-key="document:a">a</button>
        </div>
      )
    }
    render(<WithField />)
    fireEvent.keyDown(screen.getByLabelText('name'), { key: 'a', ctrlKey: true })
    expect(onReplace).not.toHaveBeenCalled()
  })

  it('does nothing where picking is not allowed', () => {
    function Off() {
      const gestures = useSelectionGestures(undefined, null)
      return (
        <div ref={gestures.ref} {...gestures.handlers}>
          <button type="button" data-select-key="document:a">a</button>
        </div>
      )
    }
    const opened = vi.fn()
    render(<div onClick={opened}><Off /></div>)
    fireEvent.click(screen.getByText('a'), { shiftKey: true })
    expect(opened).toHaveBeenCalled()
  })

  it('the first Shift-click after „Auswählen“ still starts from the open file', () => {
    const onReplace = vi.fn()
    render(<Harness selection={{ active: true, selectedKeys: new Set(), onReplace }} openId="b" />)
    fireEvent.click(screen.getByText('d'), { shiftKey: true })
    expect(onReplace).toHaveBeenLastCalledWith(['document:b', 'folder:c', 'document:d'])
  })

  it('a box released outside the pane leaves the next click alone', () => {
    const onReplace = vi.fn()
    const opened = vi.fn()
    render(
      <div>
        <div data-testid="outside" />
        <div onClick={opened}>
          <Harness selection={idle(onReplace)} />
        </div>
      </div>
    )
    fireEvent.pointerDown(screen.getByTestId('pane'), { pointerType: 'mouse', button: 0, clientX: 150, clientY: 60 })
    fireEvent.pointerMove(window, { clientX: 50, clientY: 140 })
    fireEvent.pointerUp(screen.getByTestId('outside'))
    fireEvent.click(screen.getByText('a'))
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('a cancelled pointer stream takes the box away and gives text selection back', () => {
    render(<Harness selection={idle()} />)
    fireEvent.pointerDown(screen.getByTestId('pane'), { pointerType: 'mouse', button: 0, clientX: 150, clientY: 60 })
    fireEvent.pointerMove(window, { clientX: 50, clientY: 140 })
    expect(screen.getByTestId('selection-lasso')).toBeInTheDocument()
    fireEvent.pointerCancel(window)
    expect(screen.queryByTestId('selection-lasso')).not.toBeInTheDocument()
    expect(document.body.style.userSelect).toBe('')
  })
})
