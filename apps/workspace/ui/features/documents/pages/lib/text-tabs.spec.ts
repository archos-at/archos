import { afterEach, describe, expect, it } from 'vitest'
import { closeEditedPages, editPage } from './page-editing.fixtures'

afterEach(closeEditedPages)

describe('Tab in the text', () => {
  it.each([
    ['a paragraph', 'Text'],
    ['a heading', '# Text'],
    ['a quote', '> Text'],
    ['the first entry of a list', '- Text'],
    ['the first to-do', '- [ ] Text'],
    ['a callout', ':::callout{tone="tip"}\nText\n:::'],
    ['the title of a toggle', ':::details[Text]\nInnen\n:::'],
  ])('keeps the caret and the words of %s', (_name, markdown) => {
    const page = editPage(markdown)
    page.caretAt('Text', 'end')
    const before = page.written()
    expect([page.press('Tab'), page.press('Tab', { shiftKey: true })]).toEqual([true, true])
    if (!markdown.startsWith('-')) expect(page.written()).toBe(before)
    expect(page.caret()).toBe('Text|')
  })

  it('nests an entry and brings it back out', () => {
    const page = editPage('- a\n- b')
    page.caretAt('b')
    page.press('Tab')
    expect(page.written()).toBe('- a\n  - b')
    page.press('Tab')
    expect(page.written()).toBe('- a\n  - b')
    page.press('Tab', { shiftKey: true })
    expect(page.written()).toBe('- a\n- b')
  })

  it('leaves the page once the block is chosen', () => {
    const page = editPage('Text')
    page.caretAt('Text')
    page.press('Escape')
    expect(page.press('Tab')).toBe(false)
  })
})

describe('Tab in code', () => {
  const code = (text: string): string => `\`\`\`\n${text}\n\`\`\``

  it('writes an indent at the caret', () => {
    const page = editPage(code('if a:\nb'))
    page.caretAt('b')
    page.press('Tab')
    expect(page.written()).toBe(code('if a:\n  b'))
  })

  it('moves every line that is selected in and out, but no empty one', () => {
    const page = editPage(code('eins\n\nzwei\ndrei'))
    const { from } = (page.caretAt('eins'), page.editor.state.selection)
    page.editor.commands.setTextSelection({ from: from + 2, to: from + 'eins\n\nzw'.length })
    page.press('Tab')
    expect(page.written()).toBe(code('  eins\n\n  zwei\ndrei'))
    page.press('Tab', { shiftKey: true })
    expect(page.written()).toBe(code('eins\n\nzwei\ndrei'))
  })

  it('takes a tab or a single space out as well, wherever the caret is in the line', () => {
    const page = editPage(code('\teins\n zwei'))
    page.caretAt('eins', 'end')
    page.press('Tab', { shiftKey: true })
    page.caretAt('zwei', 'end')
    page.press('Tab', { shiftKey: true })
    expect(page.written()).toBe(code('eins\nzwei'))
  })
})
