import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { PassageMarks } from '../../hooks/use-passage-marks'
import { closeEditedPages, editPage } from '../lib/page-editing.fixtures'
import { PageThreads } from './page-threads'

vi.mock('../../components/document-view/passage-threads', () => ({ PassageThreads: () => null, MissingMarks: () => null }))

afterEach(() => {
  cleanup()
  document.getSelection()?.removeAllRanges()
  closeEditedPages()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function open(selectedId: string | null = null) {
  const { editor } = editPage('Die Decke wird betoniert.')
  const select = vi.fn()
  const marks = { marks: [{ id: 'one', status: 'open', passage: { exact: 'Decke', prefix: '', suffix: '' } }], review: { select, selectedId, draft: null } } as unknown as PassageMarks
  editor.view.coordsAtPos = () => ({ left: 0, right: 0, top: 0, bottom: 0 })
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 7, inside: 0, affinity: 1 })
  render(
    <I18nProvider initialLocale="de">
      <PageThreads editor={editor} marks={marks} linkBase={null} />
    </I18nProvider>
  )
  act(() => void editor.commands.setTextSelection({ from: 5, to: 10 }))
  return { editor, text: editor.view.dom.querySelector('p') as HTMLElement, select }
}

describe('a press on words with a comment', () => {
  it('opens it at once, even where the page still holds the words chosen for the comment', () => {
    const { text, select } = open()
    document.getSelection()?.removeAllRanges()
    fireEvent.click(text)
    expect(select).toHaveBeenLastCalledWith('one')
  })

  it('opens nothing while it marks words', () => {
    const { text, select } = open()
    document.getSelection()?.selectAllChildren(text)
    fireEvent.click(text)
    expect(select).not.toHaveBeenCalled()
  })

  describe('with a finger', () => {
    const finger = (coarse = true): void => void vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query.includes('coarse'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const takesTheCaret = (text: HTMLElement): boolean => fireEvent.mouseDown(text)

    it('leaves the keyboard down, which would stand over the comment', () => {
      finger()
      expect(takesTheCaret(open().text)).toBe(false)
    })

    it('goes to the words once their comment is open', () => {
      finger()
      expect(takesTheCaret(open('one').text)).toBe(true)
    })

    it('goes to the words while somebody writes', () => {
      finger()
      const { editor, text } = open()
      vi.spyOn(editor.view, 'hasFocus').mockReturnValue(true)
      expect(takesTheCaret(text)).toBe(true)
    })

    it('is told from a mouse, which opens the comment and sets the caret', () => {
      finger(false)
      expect(takesTheCaret(open().text)).toBe(true)
    })
  })
})
