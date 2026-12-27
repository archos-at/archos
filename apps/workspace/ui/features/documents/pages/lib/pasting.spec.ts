import { afterEach, describe, expect, it } from 'vitest'
import { closeEditedPages, pastingPage, type Clipboard, type PastingPage } from './pasting.fixtures'

afterEach(closeEditedPages)

const POINTS = '<ul><li>Keller</li><li>Dach</li></ul>'
const TABLE = '| Raum | Notiz |\n| - | - |\n| Aula | hell |\n| Bad | klein |'

function pasted(markdown: string, at: string | null, clipboard: Clipboard, before = 0): PastingPage & { caretAfter: string } {
  const page = pastingPage(markdown)
  if (at) page.caretAt(at, 'end')
  if (before > 0) page.editor.commands.setTextSelection(page.editor.state.selection.from - before)
  const { doc } = page.editor.state
  page.paste(clipboard)
  const after = page.editor.state.doc
  const caretAfter = page.caret()
  after.check()
  page.undo()
  expect(page.editor.state.doc.toJSON()).toEqual(doc.toJSON())
  page.editor.commands.redo()
  expect(page.editor.state.doc.toJSON()).toEqual(after.toJSON())
  return { ...page, caretAfter }
}

const linesOfCell = (page: PastingPage, row: number, column: number): string[] => {
  const cell = page.editor.state.doc.firstChild?.child(row).child(column)
  expect(cell?.childCount).toBe(1)
  return cell?.textBetween(0, cell.content.size, '¶', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : `<${leaf.type.name}>`)).split('\n') ?? []
}

describe('a list that is pasted', () => {
  it.each([
    ['below a line', 'Offen', 0, ['paragraph:Offen', 'bulletList[listItem[paragraph:Keller], listItem[paragraph:Dach]]']],
    ['between the words of one', 'Offen', 3, ['paragraph:Of', 'bulletList[listItem[paragraph:Keller], listItem[paragraph:Dach]]', 'paragraph:fen']],
    ['above it', 'Offen', 5, ['bulletList[listItem[paragraph:Keller], listItem[paragraph:Dach]]', 'paragraph:Offen']],
  ])('stands whole %s', (_, line, before, shape) => {
    const page = pasted(line, line, { html: POINTS }, before)
    expect(page.shape()).toEqual(shape)
    expect(page.caretAfter).toBe('Dach|')
  })

  it.each([
    ['a list', '- eins\n- zwei', 'bulletList[listItem[paragraph:eins], listItem[paragraph:Keller], listItem[paragraph:Dach], listItem[paragraph:zwei]]'],
    ['to-dos', '- [ ] eins\n- [ ] zwei', 'taskList[taskItem[paragraph:eins], taskItem[paragraph:Keller], taskItem[paragraph:Dach], taskItem[paragraph:zwei]]'],
  ])('goes on in %s', (_, markdown, shape) => {
    expect(pasted(markdown, 'eins', { html: POINTS }).shape()).toEqual([shape])
  })
})

describe('what is pasted into a cell', () => {
  it.each<[string, Clipboard, string[]]>([
    ['lines of text', { text: 'eins\nzwei\ndrei' }, ['Aulaeins', 'zwei', 'drei']],
    ['a list of text', { text: '1. eins\n2. zwei' }, ['Aula1. eins', '2. zwei']],
    ['paragraphs', { html: '<p>eins</p><p>zwei</p>' }, ['Aulaeins', 'zwei']],
    ['a heading and nested points', { html: '<h2>Offen</h2><ul><li>Keller<ul><li>Pumpe</li></ul></li></ul>' }, ['AulaOffen', '• Keller', '\u00a0\u00a0\u00a0• Pumpe']],
    ['to-dos', { text: '- [ ] Statik\n- [x] Gerüst' }, ['Aula☐ Statik', '☑ Gerüst']],
    ['a check with its title', { text: ':::check[Stellplätze]\nZwei fehlen.\n:::' }, ['AulaStellplätze', 'Zwei fehlen.']],
    ['a table of one cell', { html: '<table><tr><td>eins<br>zwei</td></tr></table>' }, ['Aulaeins', 'zwei']],
  ])('stays in it, a line each: %s', (_, clipboard, lines) => {
    const page = pasted(TABLE, 'Aula', clipboard)
    expect(page.editor.state.doc.childCount).toBe(1)
    expect(linesOfCell(page, 1, 0)).toEqual(lines)
    expect(page.editor.state.doc.textContent).toContain('hellBadklein')
    expect(pastingPage(page.written()).editor.state.doc.toJSON()).toEqual(page.editor.state.doc.toJSON())
  })

  it.each<[string, Clipboard]>([
    ['a table', { html: '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>' }],
    ['text with tabs', { text: '1\t2\n3\t4' }],
  ])('spreads over the cells where it is %s', (_, clipboard) => {
    expect(pasted(TABLE, 'Aula', clipboard).written()).toBe('| Raum | Notiz |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |')
  })

  it('puts a picture below the table and keeps the words in the cell', () => {
    const page = pasted(TABLE, 'Aula', { html: '<p>neu</p><p><img src="/api/documents/d1/file"></p>' })
    expect(page.shape().at(-1)).toBe('image')
    expect(linesOfCell(page, 1, 0)).toEqual(['Aulaneu'])
  })
})

describe('a table that is pasted', () => {
  it('keeps each cell one cell, its paragraphs and points as lines in it', () => {
    const page = pasted('', null, {
      html: '<table><tr><td><p>Bauteil</p></td><td><p>Offen</p></td></tr><tr><td><p>Dach</p><p>Nord</p></td><td><ul><li>Rinne</li><li>First</li></ul></td></tr></table>',
    })
    expect(linesOfCell(page, 1, 0)).toEqual(['Dach', 'Nord'])
    expect(linesOfCell(page, 1, 1)).toEqual(['• Rinne', '• First'])
    expect(page.written()).toBe('| Bauteil | Offen |\n| - | - |\n| Dach<br>Nord | • Rinne<br>• First |')
  })

  it('has a cell in every place where its rows are not equally long', () => {
    const page = pasted('', null, { html: '<table><tr><td>Raum</td></tr><tr><td>Aula</td><td>210</td></tr></table>' })
    expect(page.written()).toBe('| Raum | |\n| - | - |\n| Aula | 210 |')
  })

  it('says merged cells once and leaves the places they covered empty', () => {
    const page = pasted('', null, {
      html: '<table><tr><td colspan="2">Erdgeschoss</td><td rowspan="2">gilt</td></tr><tr><td>Aula</td><td>210</td></tr><tr><td>Bad</td><td colspan="2">12</td></tr></table>',
    })
    expect(page.written()).toBe('| Erdgeschoss | | gilt |\n| - | - | - |\n| Aula | 210 | |\n| Bad | 12 | |')
  })
})
