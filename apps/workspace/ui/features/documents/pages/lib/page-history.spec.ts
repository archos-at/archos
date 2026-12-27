import { closeHistory } from '@tiptap/pm/history'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'
import { isToggleOpen, setToggleOpen } from './open-toggles'

afterEach(() => {
  closeEditedPages()
  vi.restoreAllMocks()
})

const LINE = 100
const FRAME = 400

/** Every line of the page is 100 px high in a frame of 400 px that has been scrolled to `top`. */
function scrolledTo(page: EditedPage, top: number): () => number {
  const { view } = page.editor
  const frame = view.dom.parentElement
  if (!frame) throw new Error('no frame')
  frame.style.overflowY = 'auto'
  vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, FRAME))
  let scrolled = top
  frame.scrollBy = ((by: ScrollToOptions) => void (scrolled += by.top ?? 0)) as typeof frame.scrollBy
  vi.spyOn(view, 'coordsAtPos').mockImplementation((at) => {
    const line = view.state.doc.resolve(at).index(0) * LINE - scrolled
    return { left: 0, right: 0, top: line, bottom: line + 20 }
  })
  return () => scrolled
}

const LINES = Array.from({ length: 20 }, (_, line) => `Zeile ${line}.`).join('\n\n')

function writtenAt(text: string): EditedPage {
  const page = editPage(LINES)
  page.caretAt(text)
  page.editor.view.dispatch(closeHistory(page.editor.state.tr).insertText('neu '))
  return page
}

describe('undo and redo', () => {
  it('leave the view alone when the place that changed is on screen, wherever the caret was', () => {
    const page = writtenAt('Zeile 12.')
    page.caretAt('Zeile 1.')
    const top = scrolledTo(page, 1100)
    page.press('z', { ctrlKey: true })
    expect(page.written()).toBe(LINES)
    page.press('z', { ctrlKey: true, shiftKey: true })
    expect(page.written()).toContain('neu Zeile 12.')
    page.press('z', { metaKey: true })
    page.press('y', { ctrlKey: true })
    expect(page.written()).toContain('neu Zeile 12.')
    expect(top()).toBe(1100)
  })

  it('show the place that changed when it is not', () => {
    const page = writtenAt('Zeile 12.')
    const top = scrolledTo(page, 0)
    page.press('z', { ctrlKey: true })
    expect(top()).toBeGreaterThan(1200 - FRAME)
    expect(top()).toBeLessThan(1200)
  })

  it('unfold the toggle that hides it', () => {
    const page = editPage(':::details[Klappe]\nInnen\n:::')
    page.caretAt('Innen')
    page.editor.commands.insertContent('neu ')
    setToggleOpen(page.editor, 0, false)
    page.press('z', { ctrlKey: true })
    expect(isToggleOpen(page.editor.state, 0)).toBe(true)
    expect(page.written()).toBe(':::details[Klappe]\nInnen\n:::')
  })

  it('belong to the page even when nothing is left to take back', () => {
    expect(editPage('Text').press('z', { ctrlKey: true })).toBe(true)
  })
})
