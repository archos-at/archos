import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { PageKeys } from './page-keys'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'
import { appendToTable, changeTable, setWidths } from './table-moves'

const TABLE = '| Bauteil | U-Wert |\n| - | -: |\n| Dach | 0,15 |'
const WIDE = `| Bauteil | U-Wert |\n| ${'-'.repeat(70)} | ${'-'.repeat(29)}: |\n| Dach | 0,15 |`

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  editor = new Editor({ element: document.createElement('div'), extensions: [...PAGE_SCHEMA, PageKeys], content: pageContent(readPageSource(markdown)) })
  return editor
}
const written = (page: Editor): string => {
  page.state.doc.check()
  return new PageText().write(page.state.doc).trimEnd()
}
const press = (page: Editor, key: string, held: KeyboardEventInit = {}): boolean =>
  page.view.someProp('handleKeyDown', (handle) => handle(page.view, new KeyboardEvent('keydown', { key, ...held }))) ?? false
const caretIn = (page: Editor, text: string): void => {
  page.state.doc.descendants((node, at) => {
    if (node.isText && node.text === text) page.commands.setTextSelection(at + 1)
  })
}
const caret = (page: Editor): { cell: string; before: string; isCaret: boolean } => {
  const { selection } = page.state
  const { parent, parentOffset } = selection.$from
  return { cell: parent.textContent, before: parent.textBetween(0, parentOffset), isCaret: selection instanceof TextSelection && selection.empty }
}
const drawn = (page: Editor): (string | undefined)[] => Array.from(page.view.dom.querySelectorAll('col'), (column) => column.style.width)

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('Tab in a table', () => {
  it('puts the caret behind the words of the next cell and of the one before, and marks nothing', () => {
    const page = open(TABLE)
    caretIn(page, 'Bauteil')
    expect(press(page, 'Tab')).toBe(true)
    expect(caret(page)).toEqual({ cell: 'U-Wert', before: 'U-Wert', isCaret: true })
    expect(press(page, 'Tab')).toBe(true)
    expect(caret(page)).toEqual({ cell: 'Dach', before: 'Dach', isCaret: true })
    expect(press(page, 'Tab', { shiftKey: true })).toBe(true)
    expect(caret(page)).toEqual({ cell: 'U-Wert', before: 'U-Wert', isCaret: true })
  })

  it('adds a row behind the last cell, aligned like the ones above it', () => {
    const page = open(TABLE)
    caretIn(page, '0,15')
    expect(press(page, 'Tab')).toBe(true)
    expect(caret(page)).toEqual({ cell: '', before: '', isCaret: true })
    expect(written(page)).toBe(`${TABLE}\n| | |`)
    const aligned: unknown[] = []
    page.state.doc.descendants(({ type, attrs }) => {
      if (type.name === 'tableCell') aligned.push(attrs.align)
    })
    expect(aligned).toEqual([null, 'right', null, 'right'])
  })

  it('leaves the table backwards from the first cell, and is no key of the table elsewhere', () => {
    const page = open(`Davor\n\n${TABLE}`)
    caretIn(page, 'Bauteil')
    expect(press(page, 'Tab', { shiftKey: true })).toBe(false)
    caretIn(page, 'Davor')
    expect(press(page, 'Tab')).toBe(false)
    expect(caret(page).cell).toBe('Davor')
  })
})

describe('a table that grows at its edge', () => {
  it('takes a row at the end, with the caret in it', () => {
    const page = open(TABLE)
    appendToTable(page, 0, 'row')
    expect(written(page)).toBe(`${TABLE}\n| | |`)
    expect(page.state.selection.$from.index(1)).toBe(2)
  })

  it('takes a column at the end, with the caret in its header', () => {
    const page = open(TABLE)
    appendToTable(page, 0, 'column')
    page.commands.insertContent('Dicke')
    expect(written(page)).toBe('| Bauteil | U-Wert | Dicke |\n| - | -: | - |\n| Dach | 0,15 | |')
  })
})

describe('the widths of a table', () => {
  it('are drawn as shares of the page, and not at all where nobody set them', () => {
    expect(drawn(open(WIDE))).toEqual(['70%', '30%'])
    editor?.destroy()
    expect(drawn(open(TABLE))).toEqual([])
  })

  it('change in one step that is undone in one step', () => {
    const page = open(TABLE)
    changeTable(page, (tr) => setWidths(tr, 0, [70, 30]))
    expect(written(page)).toBe(WIDE)
    expect(drawn(page)).toEqual(['70%', '30%'])
    page.commands.undo()
    expect(written(page)).toBe(TABLE)
    expect(drawn(page)).toEqual([])
  })

  it('make room for a new column and take the place of one that goes', () => {
    const page = open(WIDE)
    appendToTable(page, 0, 'column')
    expect(drawn(page).map((width) => Math.round(Number.parseFloat(width ?? '')))).toEqual([47, 20, 33])
    caretIn(page, 'Dach')
    page.commands.deleteColumn()
    expect(drawn(page).map((width) => Math.round(Number.parseFloat(width ?? '')))).toEqual([50, 50])
  })

  it('hold for a row that is added', () => {
    const page = open(WIDE)
    caretIn(page, '0,15')
    press(page, 'Tab')
    expect(written(page)).toBe(`${WIDE}\n| | |`)
  })

  it('go along when the table is copied', () => {
    const page = open(WIDE)
    const { dom } = page.view.serializeForClipboard(page.state.doc.slice(0, page.state.doc.content.size))
    const other = open('')
    other.view.pasteHTML(dom.innerHTML)
    expect(written(other)).toContain(WIDE)
  })
})
