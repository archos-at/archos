import { afterEach, describe, expect, it } from 'vitest'
import { closeEditedPages, writePage, type WrittenPage } from './typing.fixtures'

afterEach(closeEditedPages)

function typedAt(markdown: string, text: string, typed: string): WrittenPage {
  const page = writePage(markdown)
  page.caretAt(text)
  page.type(typed)
  return page
}

const typedInto = (...given: Parameters<typeof typedAt>): string => typedAt(...given).written()

describe('the signs of Markdown typed before the words of a point', () => {
  it('make another block of it and leave the points around it alone', () => {
    const list = '- Eins\n- Zwei\n- Drei'
    expect(typedInto(list, 'Zwei', '[] ')).toBe('- Eins\n\n* [ ] Zwei\n\n- Drei')
    expect(typedInto(list, 'Zwei', '[x] ')).toBe('- Eins\n\n* [x] Zwei\n\n- Drei')
    expect(typedInto(list, 'Zwei', '1. ')).toBe('- Eins\n\n1. Zwei\n\n- Drei')
    expect(typedInto(list, 'Zwei', '4. ')).toBe('- Eins\n\n4. Zwei\n\n- Drei')
    expect(typedInto(list, 'Zwei', '## ')).toBe('- Eins\n\n## Zwei\n\n- Drei')
    expect(typedInto(list, 'Zwei', '" ')).toBe('- Eins\n\n> Zwei\n\n- Drei')
    expect(typedInto(list, 'Zwei', '> ')).toBe('- Eins\n\n:::details[Zwei]\n:::\n\n- Drei')
    expect(typedInto('- [x] Statik\n- [ ] Gerüst', 'Statik', '- ')).toBe('- Statik\n\n* [ ] Gerüst')
  })

  it('keep the points inside it behind it', () => {
    expect(typedInto('- Eins\n  - A\n- Zwei', 'Eins', '# ')).toBe('# Eins\n\n- A\n- Zwei')
    expect(typedInto('- Eins\n  - A\n- Zwei', 'Eins', '[] ')).toBe('- [ ] Eins\n  - A\n\n* Zwei')
  })

  it('write a to-do in one go, and join it to the to-dos around it', () => {
    const page = writePage('')
    page.type('- [ ] Milch')
    expect(page.written()).toBe('- [ ] Milch')
    expect(typedInto('- [x] Statik\n\n* Zwei\n\n- [ ] Gerüst', 'Zwei', '[] ')).toBe('- [x] Statik\n- [ ] Zwei\n- [ ] Gerüst')
  })

  it('leave the caret before the words, and are given back by one undo', () => {
    const page = typedAt('- Eins\n- Zwei', 'Zwei', '[] ')
    expect(page.caret()).toBe('|Zwei')
    page.undo()
    expect(page.shape()).toEqual(['bulletList[listItem[paragraph:Eins], listItem[paragraph:[] Zwei]]'])
  })
})

describe('the signs of Markdown typed before a heading', () => {
  it('make a point or a to-do of it, but leave its number a number', () => {
    expect(typedInto('## Statik', 'Statik', '- ')).toBe('- Statik')
    expect(typedInto('## Statik', 'Statik', '[] ')).toBe('- [ ] Statik')
    expect(typedInto('## Statik', 'Statik', '1. ')).toBe('## 1. Statik')
  })
})

describe('three backticks', () => {
  it('open code on the third one, with the words behind them in it', () => {
    const page = typedAt('Davor\n\nlet a = 1', 'let a', '```')
    expect(page.written()).toBe('Davor\n\n```\nlet a = 1\n```')
    expect(page.caret()).toBe('|let a = 1')
    page.undo()
    expect(page.shape()).toEqual(['paragraph:Davor', 'paragraph:```let a = 1'])
  })

  it('do so in a point of a list as well', () => {
    expect(typedInto('- Eins\n- Zwei', 'Zwei', '```')).toBe('- Eins\n\n```\nZwei\n```')
  })
})

describe('a picture typed as Markdown', () => {
  const picture = '![Plan](https://example.org/plan.png)'

  it('gets a line below it for the words that follow', () => {
    const page = writePage('')
    page.type(`${picture} und weiter`)
    expect(page.shape()).toEqual(['image', 'paragraph:\u00a0und weiter'])
    expect(typedAt('Danach', 'Danach', `${picture}weiter `).shape()).toEqual(['image', 'paragraph:weiter Danach'])
  })

  it('leaves the line above and the line below alone', () => {
    const page = writePage('Davor\n\nDanach')
    page.caretAt('Davor', 'end')
    page.type(` ${picture}weiter`)
    expect(page.shape()).toEqual(['paragraph:Davor', 'image', 'paragraph:weiter', 'paragraph:Danach'])
  })

  it('stays the signs it is in a cell', () => {
    const page = writePage('| A | B |\n| --- | --- |\n| x | y |')
    page.caretAt('x', 'end')
    page.type(` ${picture}`)
    expect(page.shape()).toHaveLength(1)
    expect(page.shape()[0]).not.toContain('image')
  })
})

describe('blanks typed at the start of a line', () => {
  it('are still there after the page was saved and opened again', () => {
    const page = typedAt('Dach', 'Dach', '   ')
    expect(page.shape()).toEqual(['paragraph:\u00a0\u00a0\u00a0Dach'])
    expect(writePage(page.written()).shape()).toEqual(page.shape())
  })
})
