import { afterEach, describe, expect, it, vi } from 'vitest'
import { runBlock, type BlockHost, type BlockId } from './page-blocks'
import { closeEditedPages, contentOf, writePage, type WrittenPage } from './typing.fixtures'

afterEach(closeEditedPages)

const host: BlockHost = { projectId: 'p1', template: () => 'Text', blocksFrom: (markdown) => contentOf(markdown).content ?? [], addSubpage: vi.fn(), pickImage: vi.fn(), drawSketch: vi.fn(), pickFromList: vi.fn(), cite: vi.fn() }

function chosenAt(page: WrittenPage, id: BlockId, typed: string): WrittenPage {
  page.type(typed)
  const { from } = page.editor.state.selection
  runBlock(id, page.editor, { from: from - typed.trimStart().length, to: from }, host)
  return page
}

function chosenIn(markdown: string, text: string, id: BlockId): WrittenPage {
  const page = writePage(markdown)
  page.caretAt(text, 'end')
  return chosenAt(page, id, ' /x')
}

function chosenInNewPoint(markdown: string, text: string, id: BlockId): WrittenPage {
  const page = writePage(markdown)
  page.caretAt(text, 'end')
  page.press('Enter')
  return chosenAt(page, id, '/x')
}

describe('an element chosen in a point of a list', () => {
  it('is what the point becomes, once, with the points around it left alone', () => {
    const list = '- Eins\n- Zwei\n- Drei'
    expect(chosenIn(list, 'Zwei', 'heading1').written()).toBe('- Eins\n\n# Zwei\n\n- Drei')
    expect(chosenIn(list, 'Zwei', 'paragraph').written()).toBe('- Eins\n\nZwei\n\n- Drei')
    expect(chosenIn(list, 'Zwei', 'taskList').shape()).toEqual(['bulletList[listItem[paragraph:Eins]]', 'taskList[taskItem[paragraph:Zwei ]]', 'bulletList[listItem[paragraph:Drei]]'])
    expect(chosenIn(list, 'Zwei', 'callout').written()).toBe('- Eins\n\n:::callout{tone="note"}\nZwei\n:::\n\n- Drei')
    expect(chosenIn('- [x] Statik\n- [ ] Gerüst', 'Statik', 'bulletList').shape()).toEqual(['bulletList[listItem[paragraph:Statik ]]', 'taskList[taskItem[paragraph:Gerüst]]'])
  })

  it('keeps the points inside it behind it', () => {
    expect(chosenIn('- Eins\n  - A\n- Zwei', 'Eins', 'heading2').written()).toBe('## Eins\n\n- A\n- Zwei')
    expect(chosenIn('- Eins\n  - A\n  - B', 'A', 'heading2').written()).toBe('- Eins\n\n  ## A\n\n  - B')
  })

  it('leaves the point as it is when it already is one', () => {
    expect(chosenIn('- Eins\n- Zwei', 'Zwei', 'bulletList').written()).toBe('- Eins\n- Zwei')
    expect(chosenIn('Eins', 'Eins', 'paragraph').written()).toBe('Eins')
  })

  it('is given back by one undo, with the words that asked for it', () => {
    const page = chosenIn('- Eins\n- Zwei\n  - A', 'Zwei', 'heading1')
    page.undo()
    expect(page.shape()).toEqual(['bulletList[listItem[paragraph:Eins], listItem[paragraph:Zwei /x, bulletList[listItem[paragraph:A]]]]'])
    page.redo()
    expect(page.shape()[1]).toBe('heading:Zwei ')
    expect(page.caret()).toBe('Zwei |')
  })
})

describe('an element chosen in an empty point', () => {
  it('takes its place and leaves no empty point behind', () => {
    const page = chosenInNewPoint('- Eins\n- Zwei', 'Eins', 'heading1')
    expect(page.shape()).toEqual(['bulletList[listItem[paragraph:Eins]]', 'heading:', 'bulletList[listItem[paragraph:Zwei]]'])
    page.type('Dach')
    expect(page.shape()[1]).toBe('heading:Dach')
    expect(chosenInNewPoint('- Eins', 'Eins', 'table').shape()[1]).toMatch(/^table\[/)
    expect(chosenInNewPoint('- Eins', 'Eins', 'divider').shape()).toEqual(['bulletList[listItem[paragraph:Eins]]', 'horizontalRule', 'paragraph:'])
    expect(chosenInNewPoint('1. Eins\n2. Zwei', 'Eins', 'check').shape()[1]).toMatch(/^officeBlock\[/)
  })
})
