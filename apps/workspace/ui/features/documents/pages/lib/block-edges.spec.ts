import { afterEach, describe, expect, it } from 'vitest'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'

afterEach(closeEditedPages)

const TABLE = '| A | B |\n| - | - |\n| c | d |'
const COLUMNS = '::::columns\n:::column\nlinks\n:::\n\n:::column\nrechts\n:::\n::::'
const TOGGLE = ':::details[Klappe]\nInnen\n:::'

const WHOLE = [
  ['a divider', '---'],
  ['a formula', '$$\nE\n$$'],
  ['a diagram', '```mermaid\ngraph TD\n```'],
  ['a picture', '![Foto](/api/documents/x/file)'],
  ['a file still missing', '::file[Plan]'],
  ['the contents', '::contents'],
] as const

const below = (markdown: string): EditedPage => {
  const page = editPage(`Vor\n\n${markdown}\n\nNach`)
  page.caretAt('Nach')
  return page
}
const above = (markdown: string): EditedPage => {
  const page = editPage(`Vor\n\n${markdown}\n\nNach`)
  page.caretAt('Vor', 'end')
  return page
}

describe('Backspace at the start of a line and Delete at the end of one', () => {
  it.each(WHOLE)('choose %s first and take it away only when pressed again', (_name, markdown) => {
    const presses = [
      { page: below(markdown), key: 'Backspace' },
      { page: above(markdown), key: 'Delete' },
    ]
    for (const { page, key } of presses) {
      const before = page.written()
      expect(page.press(key)).toBe(true)
      expect(page.chosen()).not.toBeNull()
      expect(page.editor.view.dom.querySelectorAll('.page-block-selected')).toHaveLength(1)
      expect(page.written()).toBe(before)
      page.press(key)
      expect(page.written()).toBe('Vor\n\nNach')
    }
  })

  it.each([
    ['a table', TABLE, 'd|', '|A'],
    ['columns', COLUMNS, 'rechts|', '|links'],
  ])('go into %s and change nothing', (_name, markdown, end, start) => {
    const [after, before] = [below(markdown), above(markdown)]
    const written = after.written()
    after.press('Backspace')
    before.press('Delete')
    expect([after.caret(), before.caret()]).toEqual([end, start])
    expect([after.written(), before.written()]).toEqual([written, written])
  })

  it('takes an empty line along on the way', () => {
    const page = editPage(`${TABLE}\n\nweg`)
    page.caretAt('weg')
    page.editor.commands.setTextSelection({ from: page.editor.state.selection.from, to: page.editor.state.selection.from + 3 })
    page.editor.commands.deleteSelection()
    page.press('Backspace')
    expect(page.written()).toBe(TABLE)
    expect(page.caret()).toBe('d|')
  })

  it('leave the arrow back into a table', () => {
    const page = below(TABLE)
    expect(page.press('ArrowLeft')).toBe(true)
    expect(page.caret()).toBe('d|')
  })
})

describe('the title of a closed toggle', () => {
  it('takes the words of the line below it, and what is folded away stays', () => {
    const [back, forward] = [below(TOGGLE), below(TOGGLE)]
    back.press('Backspace')
    forward.caretAt('Klappe', 'end')
    forward.press('Delete')
    for (const page of [back, forward]) {
      expect(page.caret()).toBe('Klappe|Nach')
      expect(page.written()).toBe('Vor\n\n:::details[KlappeNach]\nInnen\n:::')
    }
  })

  it('only gets the caret where the line cannot join it', () => {
    const page = below(`${TOGGLE}\n\n- Punkt`)
    page.caretAt('Punkt')
    const before = page.written()
    page.press('Backspace')
    expect(page.written()).toBe(before.replace('- Punkt', 'Punkt'))
    page.press('Backspace')
    expect(page.caret()).toBe('Klappe|Punkt')
  })

  it('is the end of the page for Delete when nothing follows', () => {
    const page = editPage(TOGGLE)
    page.caretAt('Klappe', 'end')
    expect(page.press('Delete')).toBe(true)
    expect(page.written()).toBe(TOGGLE)
  })

  it('is entered from above and not touched', () => {
    const page = above(TOGGLE)
    const before = page.written()
    page.press('Delete')
    expect(page.caret()).toBe('|Klappe')
    expect(page.written()).toBe(before)
  })
})

describe('Backspace in an empty column', () => {
  const emptied = (markdown: string, text: string): EditedPage => {
    const page = editPage(markdown)
    page.caretAt(text)
    const { from } = page.editor.state.selection
    page.editor.commands.deleteRange({ from, to: from + text.length })
    return page
  }

  it('takes the column away, and the last one left unwraps', () => {
    const page = emptied(COLUMNS, 'rechts')
    page.press('Backspace')
    expect(page.written()).toBe('links')
    expect(page.caret()).toBe('links|')
  })

  it('leaves the other columns beside each other', () => {
    const page = emptied(COLUMNS.replace('\n::::', '\n\n:::column\nEnde\n:::\n::::').replace('::::columns\n\n:::column\nEnde\n:::', '::::columns'), 'links')
    page.press('Backspace')
    expect(page.shape()).toEqual(['columns[column[paragraph:rechts], column[paragraph:Ende]]'])
    expect(page.caret()).toBe('|rechts')
  })

  it('does not pull words out of a column that has some', () => {
    const page = editPage(COLUMNS)
    const before = page.written()
    page.caretAt('links')
    page.press('Backspace')
    page.caretAt('rechts')
    page.press('Backspace')
    expect(page.written()).toBe(before)
    expect(page.caret()).toBe('links|')
  })
})
