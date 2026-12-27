import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { PageKeys } from './page-keys'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'
import { cellAt, changeTable, insertRow, moveInTable } from './table-moves'

const TABLE = '| Raum | Fläche |\n| - | -: |\n| Aula | 210 |\n| Bad | 12 |'

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  editor?.destroy()
  editor = new Editor({ element: document.createElement('div'), extensions: [...PAGE_SCHEMA, PageKeys], content: pageContent(readPageSource(markdown)) })
  return editor
}
const written = (page: Editor): string => {
  page.state.doc.check()
  return new PageText().write(page.state.doc).trimEnd()
}
const press = (page: Editor, key: string, held: KeyboardEventInit = {}): boolean =>
  page.view.someProp('handleKeyDown', (handle) => handle(page.view, new KeyboardEvent('keydown', { key, ...held }))) ?? false
const caretIn = (page: Editor, text: string): Editor => {
  page.state.doc.descendants((node, at) => {
    if (node.isText && node.text === text) page.commands.setTextSelection(at + text.length)
  })
  return page
}
const shown = (page: Editor): string[] => Array.from(page.view.dom.querySelectorAll('tr'), (row) => Array.from(row.children, (cell) => `${cell.tagName === 'TH' ? '#' : ''}${cell.textContent}`).join('|'))
const reopened = (page: Editor): string[] => {
  const text = written(page)
  return shown(open(text))
}
const change = (page: Editor, by: Parameters<typeof moveInTable>[2]): void => {
  const place = cellAt(page.state)
  if (place) changeTable(page, (tr) => moveInTable(tr, place, by))
}
const wordsBeforeCaret = ({ state: { selection } }: Editor): string => selection.$from.parent.textBetween(0, selection.$from.parentOffset)

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('the first row of a table is its header, on screen as in what is saved', () => {
  it('after a row is put above it', () => {
    const page = caretIn(open(TABLE), 'Raum')
    changeTable(page, (tr) => insertRow(tr, 0, 0))
    const after = ['#|#', 'Raum|Fläche', 'Aula|210', 'Bad|12']
    expect(shown(page)).toEqual(after)
    page.commands.undo()
    expect(written(page)).toBe(TABLE)
    page.commands.redo()
    expect(shown(page)).toEqual(after)
    expect(reopened(page)).toEqual(after)
  })

  it('after it is deleted', () => {
    const page = caretIn(open(TABLE), 'Raum')
    page.commands.deleteRow()
    expect(shown(page)).toEqual(['#Aula|#210', 'Bad|12'])
    expect(reopened(page)).toEqual(['#Aula|#210', 'Bad|12'])
  })

  it('after a table without one is pasted', () => {
    const page = open('')
    page.view.pasteHTML('<table><tr><td>Raum</td><td>m2</td></tr><tr><th>Aula</th><td>210</td></tr></table>')
    expect(shown(page)).toEqual(['#Raum|#m2', 'Aula|210'])
  })

  it('and every column is aligned as one, as its header says', () => {
    const page = caretIn(open(TABLE), 'Aula')
    page.commands.setCellAttribute('align', 'center')
    expect(page.state.doc.firstChild?.child(1).firstChild?.attrs.align).toBeNull()
    expect(written(page)).toBe(TABLE)
  })
})

describe('a row or a column that moves', () => {
  it('takes the caret with it and is undone in one step', () => {
    const page = caretIn(open(TABLE), 'Bad')
    change(page, { rows: -1 })
    expect(shown(page)).toEqual(['#Raum|#Fläche', 'Bad|12', 'Aula|210'])
    expect(wordsBeforeCaret(page)).toBe('Bad')
    change(page, { columns: 1 })
    expect(shown(page)).toEqual(['#Fläche|#Raum', '12|Bad', '210|Aula'])
    expect(wordsBeforeCaret(page)).toBe('Bad')
    expect(written(page)).toBe('| Fläche | Raum |\n| -: | - |\n| 12 | Bad |\n| 210 | Aula |')
    page.commands.undo()
    expect(shown(page)).toEqual(['#Raum|#Fläche', 'Bad|12', 'Aula|210'])
    page.commands.undo()
    expect(written(page)).toBe(TABLE)
  })

  it('becomes the header at the top, and what was the header keeps its words', () => {
    const page = caretIn(open(TABLE), 'Aula')
    change(page, { rows: -1 })
    expect(shown(page)).toEqual(['#Aula|#210', 'Raum|Fläche', 'Bad|12'])
    expect(reopened(page)).toEqual(['#Aula|#210', 'Raum|Fläche', 'Bad|12'])
  })

  it('stays where it is at the edge', () => {
    const page = caretIn(open(TABLE), 'Raum')
    change(page, { rows: -1 })
    change(page, { columns: -1 })
    expect(written(page)).toBe(TABLE)
    expect(page.can().undo()).toBe(false)
  })
})

describe('signs typed into a cell', () => {
  const type = (page: Editor, text: string): void => {
    for (const char of text) {
      const { from, to } = page.state.selection
      const insert = () => page.state.tr.insertText(char, from, to)
      if (!page.view.someProp('handleTextInput', (handle) => handle(page.view, from, to, char, insert))) page.view.dispatch(insert())
    }
  }

  it.each(['---', '![Plan](/api/documents/d1/file)'])('stay there and never cut the table: %s', (signs) => {
    const page = open('| Raum | Fläche |\n| - | - |\n| | 210 |')
    page.commands.setTextSelection((cellAt(caretIn(page, '210').state)?.cell ?? 0) - 2)
    type(page, signs)
    expect(shown(page)).toEqual(['#Raum|#Fläche', `${signs}|210`])
    expect(reopened(page)).toEqual(['#Raum|#Fläche', `${signs}|210`])
  })

  it('become the block they stand for in a line', () => {
    const page = open('')
    type(page, '---')
    expect(page.state.doc.firstChild?.type.name).toBe('horizontalRule')
  })
})

describe('lines in a cell', () => {
  it.each([['Enter', {}], ['Enter', { shiftKey: true }]])('are made by %s %o and are there after the page is opened again', (key, held) => {
    const page = caretIn(open(TABLE), '210')
    page.commands.insertContent(' m2')
    expect(press(page, key, held)).toBe(true)
    page.commands.insertContent('mit Bühne')
    expect(press(page, key, held)).toBe(true)
    page.commands.insertContent('und Galerie')
    const saved = TABLE.replace('210', '210 m2<br>mit Bühne<br>und Galerie')
    expect(written(page)).toBe(saved)
    const again = open(saved)
    expect(written(again)).toBe(saved)
    expect(again.view.dom.querySelectorAll('td br:not(.ProseMirror-trailingBreak)')).toHaveLength(2)
  })

  it('leave whole cells that are chosen as they are', () => {
    const page = caretIn(open(TABLE), 'Aula')
    const place = page.state.selection.$from.before(-1)
    page.commands.setCellSelection({ anchorCell: place, headCell: place + (page.state.doc.nodeAt(place)?.nodeSize ?? 0) })
    expect(press(page, 'Enter')).toBe(true)
    expect(written(page)).toBe(TABLE)
    expect(page.state.selection.empty).toBe(true)
    expect(page.state.selection.$from.parent.textContent).toBe('210')
  })

  it('keep words that look like one', () => {
    const page = caretIn(open(TABLE), 'Aula')
    page.commands.insertContent([{ type: 'text', text: ' <br> steht da' }])
    expect(shown(open(written(page)))[1]).toBe('Aula <br> steht da|210')
  })
})
