import { afterEach, describe, expect, it } from 'vitest'
import { runBlock, type BlockHost, type BlockId } from './page-blocks'
import { closeEditedPages, contentOf, writePage, type WrittenPage } from './typing.fixtures'

afterEach(closeEditedPages)

const none = (): void => undefined
const host: BlockHost = { projectId: 'p1', template: () => 'Text', blocksFrom: (markdown) => contentOf(markdown).content ?? [], addSubpage: none, pickImage: none, drawSketch: none, pickFromList: none, cite: none }

function chosen(page: WrittenPage, id: BlockId): void {
  page.type('/x')
  const { from } = page.editor.state.selection
  runBlock(id, page.editor, { from: from - 2, to: from }, host)
}

describe('redo', () => {
  it('leaves the caret in the element that was chosen, not in the line below', () => {
    const page = writePage('Dach\n\nKeller')
    page.caretAt('Dach', 'end')
    chosen(page, 'heading1')
    chosen(page, 'quote')
    page.undo()
    page.undo()
    page.undo()
    expect(page.written()).toBe('Dach\n\nKeller')
    page.redo()
    page.redo()
    page.redo()
    expect(page.shape()).toEqual(['blockquote[paragraph:Dach]', 'paragraph:Keller'])
    expect(page.caret()).toBe('Dach|')
  })

  it('goes to the place that changes, wherever the caret stood when it was taken back', () => {
    const page = writePage('Dach\n\nKeller')
    page.caretAt('Dach', 'end')
    page.type('!')
    page.caretAt('Keller', 'end')
    page.undo()
    page.redo()
    expect(page.caret()).toBe('Dach!|')
  })
})
