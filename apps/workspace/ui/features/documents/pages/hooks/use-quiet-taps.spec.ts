import { act, renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_SCHEMA } from '../lib/page-schema'
import { pageContent, readPageSource } from '../lib/page-source'
import { useQuietTaps } from './use-quiet-taps'

let editor: Editor

const toldLater = (event: Event): void => event.stopPropagation()

const page = (): HTMLElement => editor.view.dom
const bringsKeyboard = (): boolean => document.activeElement === page() && page().getAttribute('inputmode') !== 'none'

function tap(target: Element | null | undefined): void {
  if (!target) throw new Error('nothing to tap')
  const how = { bubbles: true, cancelable: true }
  act(() => {
    target.dispatchEvent(new PointerEvent('pointerdown', how))
    if (target.dispatchEvent(new MouseEvent('mousedown', how))) page().focus()
    target.dispatchEvent(new MouseEvent('mouseup', how))
    target.dispatchEvent(new MouseEvent('click', how))
  })
}

beforeEach(() => {
  window.addEventListener('selectionchange', toldLater, true)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: PAGE_SCHEMA,
    content: pageContent(readPageSource('Text\n\n[Link](https://example.org)\n\n---\n\n![Foto](/foto.png)\n\nEnde')),
  })
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue(null)
  renderHook(() => useQuietTaps(editor))
})

afterEach(() => {
  window.removeEventListener('selectionchange', toldLater, true)
  editor.destroy()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a tap on a page nobody is writing on', () => {
  it('brings the keyboard for text', () => {
    tap(page().querySelector('p'))
    expect(bringsKeyboard()).toBe(true)
  })

  it('leaves the page alone when it lands on a link', () => {
    tap(page().querySelector('a'))
    expect(document.activeElement).not.toBe(page())
    expect(page()).not.toHaveAttribute('inputmode')
  })

  it('selects a divider without the keyboard, which the next tap on text brings', () => {
    tap(page().querySelector('hr'))
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    expect(bringsKeyboard()).toBe(false)
    tap(page().querySelector('p'))
    expect(bringsKeyboard()).toBe(true)
  })

  it('keeps the keyboard away from a picture until a line is written under it', () => {
    tap(page().querySelector('img'))
    expect(bringsKeyboard()).toBe(false)
    act(() => void editor.commands.setTextSelection(2))
    expect(bringsKeyboard()).toBe(true)
  })
})
