import { afterEach, describe, expect, it } from 'vitest'
import { selectBlocks } from './block-moves'
import { closeEditedPages, pastingPage, type PastingPage } from './pasting.fixtures'

afterEach(closeEditedPages)

function copiedOnto(markdown: string, text: string, onto = text): PastingPage {
  const page = pastingPage(markdown)
  page.caretAt(text)
  page.press('Escape')
  const clipboard = page.copied()
  page.caretAt(onto)
  page.press('Escape')
  page.paste(clipboard)
  return page
}

const CALLOUT = ':::callout{tone="tip"}\nKasten\n:::'

describe('pasting while whole blocks are chosen', () => {
  it.each([
    ['a paragraph', 'Eins\n\nZwei', 'Eins', 'Eins\n\nEins\n\nZwei', 'paragraph:Eins'],
    ['an entry', '- Eins\n- Zwei', 'Eins', '- Eins\n- Eins\n- Zwei', 'listItem[paragraph:Eins]'],
    ['a to-do', '- [x] Eins\n- [ ] Zwei', 'Eins', '- [x] Eins\n- [x] Eins\n- [ ] Zwei', 'taskItem[paragraph:Eins]'],
    ['a line in a callout', CALLOUT, 'Kasten', CALLOUT.replace('Kasten', 'Kasten\n\nKasten'), 'paragraph:Kasten'],
    ['a heading', '## Eins\n\nZwei', 'Eins', '## Eins\n\n## Eins\n\nZwei', 'heading:Eins'],
  ])('puts a copy below and chooses it: %s', (_name, markdown, text, written, chosen) => {
    const page = copiedOnto(markdown, text)
    expect(page.written()).toBe(written)
    expect(page.chosen()).toBe(chosen)
    page.undo()
    expect(page.written()).toBe(markdown)
  })

  it.each([CALLOUT, ':::details[Klappe]\nInnen\n:::', '---', '| A |\n| - |\n| b |', '```js\nlet a\n```'])('copies a block with everything in it: %j', (block) => {
    const page = pastingPage(`Vor\n\n${block}\n\nNach`)
    const from = 5
    selectBlocks(page.editor, { from, to: from + (page.editor.state.doc.nodeAt(from)?.nodeSize ?? 0) })
    page.paste(page.copied())
    expect(page.written()).toBe(`Vor\n\n${block}\n\n${block}\n\nNach`)
  })

  it('puts an entry below a paragraph into the list that follows', () => {
    expect(copiedOnto('Eins\n\n1. Zwei', 'Zwei', 'Eins').written()).toBe('Eins\n\n1. Zwei\n2. Zwei')
  })

  it('makes a line of words that came from elsewhere', () => {
    const page = pastingPage('Eins\n\nZwei')
    page.caretAt('Eins')
    page.press('Escape')
    page.paste({ text: 'neu' })
    expect(page.written()).toBe('Eins\n\nneu\n\nZwei')
  })
})
