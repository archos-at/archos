import { afterEach, describe, expect, it } from 'vitest'
import { isToggleOpen } from './open-toggles'
import { closeEditedPages, writePage, type WrittenPage } from './typing.fixtures'

afterEach(closeEditedPages)

function pressed(markdown: string, text: string, edge: 'start' | 'end', ...keys: string[]): WrittenPage {
  const page = writePage(markdown)
  page.caretAt(text, edge)
  for (const key of keys) page.press(key)
  return page
}

const after = (...given: Parameters<typeof pressed>): string => pressed(...given).written()

function expectUndone(markdown: string, text: string, edge: 'start' | 'end', key: string): void {
  const page = writePage(markdown)
  const before = page.editor.state.doc
  page.caretAt(text, edge)
  page.press(key)
  expect(page.editor.state.doc.eq(before)).toBe(false)
  page.undo()
  expect(page.shape()).toEqual(before.children.map((node) => expect.stringContaining(node.type.name)))
  expect(page.editor.state.doc.eq(before)).toBe(true)
}

describe('Delete at the end of a line', () => {
  it('brings the words of the next line up, out of a list and into one', () => {
    expect(after('- Eins\n- Zwei\n\nDanach', 'Zwei', 'end', 'Delete')).toBe('- Eins\n- ZweiDanach')
    expect(after('Davor\n\n- Eins\n- Zwei', 'Davor', 'end', 'Delete')).toBe('DavorEins\n\n- Zwei')
    expect(after('Davor\n\n1. Eins\n2. Zwei', 'Davor', 'end', 'Delete')).toBe('DavorEins\n\n1. Zwei')
    expect(after('Davor\n\n- [x] Statik\n- [x] Gerüst', 'Davor', 'end', 'Delete')).toBe('DavorStatik\n\n- [x] Gerüst')
    expect(after('- [x] Statik\n- [ ] Gerüst\n\nDanach', 'Statik', 'end', 'Delete')).toBe('- [x] StatikGerüst\n\nDanach')
  })

  it('leaves what stood inside the next point where it was', () => {
    expect(after('- Eins\n  - A\n  - B\n- Zwei', 'Eins', 'end', 'Delete')).toBe('- EinsA\n  - B\n- Zwei')
    expect(after('- Eins\n- Zwei\n  - A\n- Drei', 'Eins', 'end', 'Delete')).toBe('- EinsZwei\n  - A\n- Drei')
    expect(after('- Eins\n  - A\n- Zwei\n  - B\n- Drei', 'A', 'end', 'Delete')).toBe('- Eins\n  - AZwei\n  - B\n- Drei')
    expect(after('- Eins\n  - A\n    - A1\n  - B', 'Eins', 'end', 'Delete')).toBe('- EinsA\n  - A1\n  - B')
  })

  it('reaches into a quote, a callout, a heading and code, and out of them', () => {
    expect(after('Davor\n\n> Innen\n\nDanach', 'Davor', 'end', 'Delete')).toBe('DavorInnen\n\nDanach')
    expect(after('Davor\n\n> Innen\n>\n> Mehr', 'Davor', 'end', 'Delete')).toBe('DavorInnen\n\n> Mehr')
    expect(after('Davor\n\n:::callout{tone="note"}\nInnen\n:::', 'Davor', 'end', 'Delete')).toBe('DavorInnen')
    expect(after('Davor\n\n## Titel\n\nText', 'Davor', 'end', 'Delete')).toBe('DavorTitel\n\nText')
    expect(after('## Titel\n\nText', 'Titel', 'end', 'Delete')).toBe('## TitelText')
    expect(after('Davor\n\n```\neins\nzwei\n```', 'Davor', 'end', 'Delete')).toBe('Davoreins\n\n```\nzwei\n```')
    expect(after('> Innen\n\nDanach', 'Innen', 'end', 'Delete')).toBe('> InnenDanach')
  })

  it('keeps the caret where it was, and an empty line gives way to the next', () => {
    expect(pressed('- Zwei\n\nDanach', 'Zwei', 'end', 'Delete').caret()).toBe('Zwei|Danach')
    const page = writePage('Davor\n\nx\n\n## Titel')
    page.caretAt('x')
    page.editor.commands.deleteRange({ from: page.placeOf('x') + 1, to: page.placeOf('x') + 2 })
    page.press('Delete')
    expect(page.written()).toBe('Davor\n\n## Titel')
    expect(page.caret()).toBe('|Titel')
  })

  it('is given back by one undo', () => {
    expectUndone('- Eins\n  - A\n- [x] Zwei\n  - B', 'A', 'end', 'Delete')
    expectUndone('Davor\n\n- [x] Statik\n- [ ] Gerüst', 'Davor', 'end', 'Delete')
    expectUndone('Davor\n\n> Innen\n>\n> Mehr', 'Davor', 'end', 'Delete')
  })
})

describe('Backspace at the start of a line', () => {
  it('makes plain text of a heading first, then joins it with the line above', () => {
    expect(after('Davor\n\n## Titel', 'Titel', 'start', 'Backspace')).toBe('Davor\n\nTitel')
    expect(after('Davor\n\n## Titel', 'Titel', 'start', 'Backspace', 'Backspace')).toBe('DavorTitel')
    expect(after('# Titel\n\nDanach', 'Titel', 'start', 'Backspace')).toBe('Titel\n\nDanach')
  })

  it('takes a quote away before its words', () => {
    expect(after('Davor\n\n> Innen\n>\n> Mehr', 'Innen', 'start', 'Backspace')).toBe('Davor\n\nInnen\n\nMehr')
    expect(after('> Innen', 'Innen', 'start', 'Backspace')).toBe('Innen')
    expect(pressed('Davor\n\n> Innen', 'Innen', 'start', 'Backspace').caret()).toBe('|Innen')
  })

  it('makes one line of text of every line of code', () => {
    const page = pressed('```ts\nqqq\n\n  rrr\n```\n\nEnde', 'qqq', 'start', 'Backspace')
    expect(page.shape()).toEqual(['paragraph:qqq', 'paragraph:', 'paragraph:  rrr', 'paragraph:Ende'])
    expect(page.caret()).toBe('|qqq')
    page.undo()
    expect(page.written()).toBe('```ts\nqqq\n\n  rrr\n```\n\nEnde')
  })

  it('goes on in the last line of a list, a quote or a callout above', () => {
    expect(after('- Eins\n  - A\n\nDanach', 'Danach', 'start', 'Backspace')).toBe('- Eins\n  - ADanach')
    expect(after('> Innen\n\nDanach', 'Danach', 'start', 'Backspace')).toBe('> InnenDanach')
    expect(after(':::callout{tone="note"}\nInnen\n:::\n\nDanach', 'Danach', 'start', 'Backspace')).toBe(':::callout{tone="note"}\nInnenDanach\n:::')
  })

  it('still takes back what a shortcut has just made', () => {
    const page = writePage('')
    page.type('## ')
    expect(page.shape()).toEqual(['heading:'])
    page.press('Backspace')
    expect(page.shape()).toEqual(['paragraph:## '])
  })

  it('is given back by one undo', () => {
    expectUndone('Davor\n\n## Titel', 'Titel', 'start', 'Backspace')
    expectUndone('> Innen\n>\n> Mehr', 'Innen', 'start', 'Backspace')
    expectUndone('- Eins\n  - A\n\nDanach', 'Danach', 'start', 'Backspace')
  })
})

describe('Ctrl+Enter', () => {
  const press = (page: WrittenPage): boolean => page.press('Enter', { ctrlKey: true })

  it('ticks the to-do the caret is in, and that one alone', () => {
    const page = writePage('- [ ] Statik\n  - [ ] Angebot\n- [ ] Gerüst')
    page.caretAt('Angebot', 'end')
    press(page)
    expect(page.written()).toBe('- [ ] Statik\n  - [x] Angebot\n- [ ] Gerüst')
    expect(page.caret()).toBe('Angebot|')
    press(page)
    expect(page.written()).toBe('- [ ] Statik\n  - [ ] Angebot\n- [ ] Gerüst')
    page.undo()
    expect(page.written()).toBe('- [ ] Statik\n  - [x] Angebot\n- [ ] Gerüst')
  })

  it('ticks every to-do that is marked', () => {
    const page = writePage('- [ ] Statik\n- [x] Angebot\n- [ ] Gerüst')
    page.editor.commands.setTextSelection({ from: page.placeOf('Statik') + 3, to: page.placeOf('Angebot') + 3 })
    press(page)
    expect(page.written()).toBe('- [x] Statik\n- [x] Angebot\n- [ ] Gerüst')
  })

  it('folds a toggle from its title and opens it again', () => {
    const page = writePage(':::details[Mehr]\nInnen\n:::')
    const at = page.placeOf('Mehr') - 1
    page.caretAt('Mehr', 'end')
    const was = isToggleOpen(page.editor.state, at)
    press(page)
    expect(isToggleOpen(page.editor.state, at)).toBe(!was)
    press(page)
    expect(isToggleOpen(page.editor.state, at)).toBe(was)
    expect(page.written()).toBe(':::details[Mehr]\nInnen\n:::')
  })
})
