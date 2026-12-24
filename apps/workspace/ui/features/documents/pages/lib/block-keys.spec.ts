import { afterEach, describe, expect, it, vi } from 'vitest'
import { extendAt, extendToRun } from './block-keys'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'

afterEach(() => {
  closeEditedPages()
  vi.restoreAllMocks()
})

const LINES = 'Eins\n\nZwei\n\nDrei\n\nVier'

const chose = (markdown: string, text: string): EditedPage => {
  const page = editPage(markdown)
  page.caretAt(text)
  page.press('Escape')
  return page
}
const type = ({ editor: { view } }: EditedPage, text: string): void => {
  const { from, to } = view.state.selection
  view.someProp('handleTextInput', (handle) => handle(view, from, to, text, () => view.state.tr))
}

describe('a whole block that is chosen', () => {
  it.each([
    ['a paragraph', 'Eins\n\nZwei', 'Eins', ['paragraph:Eins', 'paragraph:x', 'paragraph:Zwei']],
    ['an entry', '- Eins\n- Zwei', 'Eins', ['bulletList[listItem[paragraph:Eins], listItem[paragraph:x], listItem[paragraph:Zwei]]']],
  ])('is not replaced by what is typed, which starts a line below: %s', (_name, markdown, text, shape) => {
    const page = chose(markdown, text)
    type(page, 'x')
    expect(page.shape()).toEqual(shape)
    expect(page.caret()).toBe('x|')
  })

  it.each(['---', '::contents', '$$\nE\n$$', '![Foto](/api/documents/x/file)'])('is not replaced either when the arrows came to it: %j', (block) => {
    const page = editPage(`Vor\n\n${block}\n\nNach`)
    page.editor.commands.setNodeSelection(page.placeOf('Vor') + 5)
    type(page, 'x')
    expect(page.written()).toBe(`Vor\n\n${block}\n\nx\n\nNach`)
  })

  it('brings the next one into view when the arrows choose it', () => {
    const shown = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => undefined)
    const page = chose(LINES, 'Zwei')
    page.press('ArrowDown')
    expect(page.chosen()).toBe('paragraph:Drei')
    page.press('ArrowDown', { shiftKey: true })
    expect(page.chosen()).toBe('paragraph:Drei, paragraph:Vier')
    expect(shown.mock.contexts.map((element) => (element as HTMLElement).textContent)).toEqual(['Drei', 'Vier'])
    expect(shown).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
  })

  it('is never one that a closed toggle hides', () => {
    const page = chose('Eins\n\n:::details[Klappe]\nInnen\n:::\n\nZwei', 'Eins')
    page.press('ArrowDown')
    expect(page.chosen()).toBe('toggle[toggleSummary:Klappe, paragraph:Innen]')
    page.press('ArrowDown')
    expect(page.chosen()).toBe('paragraph:Zwei')
  })
})

describe('Shift and another block', () => {
  const runOf = (page: EditedPage, text: string) => ({ from: page.placeOf(text), to: page.placeOf(text) + text.length + 2 })

  it('choose everything from the first one up to it, both ways', () => {
    const page = chose(LINES, 'Zwei')
    expect(extendToRun(page.editor, runOf(page, 'Vier'))).toBe(true)
    expect(page.chosen()).toBe('paragraph:Zwei, paragraph:Drei, paragraph:Vier')
    extendToRun(page.editor, runOf(page, 'Eins'))
    expect(page.chosen()).toBe('paragraph:Eins, paragraph:Zwei')
    extendToRun(page.editor, runOf(page, 'Drei'))
    expect(page.chosen()).toBe('paragraph:Zwei, paragraph:Drei')
  })

  it('find the block under the pointer', () => {
    const page = chose(LINES, 'Zwei')
    vi.spyOn(page.editor.view, 'posAtCoords').mockReturnValue({ pos: page.placeOf('Drei') + 2, inside: page.placeOf('Drei'), affinity: 1 })
    expect(extendAt(page.editor.view, 10, 10)).toBe(true)
    expect(page.chosen()).toBe('paragraph:Zwei, paragraph:Drei')
  })

  it('stay with the text while no block is chosen', () => {
    const page = editPage(LINES)
    page.caretAt('Zwei')
    expect(extendToRun(page.editor, runOf(page, 'Vier'))).toBe(false)
    expect(extendAt(page.editor.view, 10, 10)).toBe(false)
  })
})
