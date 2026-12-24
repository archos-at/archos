import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { changeCitation, labelOf, placeCitation, securely, titleIn, withinWorkspace } from './citation-place'
import { NO_CITATION } from './page-citations'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'

let editor: Editor | null = null
afterEach(() => {
  editor?.destroy()
  editor = null
})

const NOTE = { ...NO_CITATION, label: 'Merkblatt', url: 'https://example.at/a' }
const WRITTEN = ':cite[Merkblatt]{url="https://example.at/a"}'

function withCaret(text: string): Editor {
  const [before = '', after = ''] = text.split('|')
  editor = new Editor({ element: document.createElement('div'), extensions: PAGE_SCHEMA, content: pageContent(readPageSource('')) })
  if (before + after) editor.commands.insertContentAt(1, { type: 'text', text: before + after })
  editor.commands.setTextSelection(1 + before.length)
  return editor
}
const written = (made: Editor): string => new PageText().write(made.state.doc).trimEnd()

describe('a citation at the caret', () => {
  it.each([
    ['Die Wand trägt|', `Die Wand trägt${WRITTEN}!`],
    ['Die Wand trägt |', `Die Wand trägt${WRITTEN}!`],
    ['Die Wand trägt |.', `Die Wand trägt${WRITTEN}!.`],
    ['Die Wand | trägt', `Die Wand${WRITTEN}! trägt`],
    ['Die Wand |trägt', `Die Wand${WRITTEN} !trägt`],
    ['|Die Wand', `${WRITTEN}!Die Wand`],
  ])('goes tight behind the word, and writing goes on after it: %s', (text, expected) => {
    const made = withCaret(text)
    placeCitation(made, NOTE)
    made.view.dispatch(made.state.tr.insertText('!'))
    expect(written(made)).toBe(expected)
  })

  it('is changed only where one stands', () => {
    const made = withCaret('Die Wand|')
    placeCitation(made, NOTE)
    changeCitation(made, 2, { ...NOTE, label: 'Anders' })
    changeCitation(made, undefined, { ...NOTE, label: 'Anders' })
    expect(written(made)).toBe(`Die Wand${WRITTEN}`)
    changeCitation(made, 9, { ...NOTE, label: 'Anders' })
    expect(written(made)).toBe('Die Wand:cite[Anders]{url="https://example.at/a"}')
  })
})

describe('the name of a citation', () => {
  const inWords = ({ page, clause }: { page: number | null; clause: string | null }): string[] => [...(clause ? [`Punkt ${clause}`] : []), ...(page ? [`S. ${page}`] : [])]

  it('is made of the source and the place, and gives the source back', () => {
    const label = labelOf('Leitfaden', { page: 5, clause: '3.1' }, inWords)
    expect(label).toBe('Leitfaden, Punkt 3.1, S. 5')
    expect(titleIn({ ...NO_CITATION, label, page: 5, clause: '3.1' }, inWords)).toBe('Leitfaden')
    expect(titleIn({ ...NO_CITATION, label: 'Leitfaden', page: 5 }, inWords)).toBe('Leitfaden')
    expect(titleIn({ ...NO_CITATION, label: 'Leitfaden' }, inWords)).toBe('Leitfaden')
  })
})

describe('a pasted address', () => {
  it('is taken from the workspace without its origin, and from outside only over a safe connection', () => {
    expect(withinWorkspace('http://localhost:3000/app/files?doc=1', 'http://localhost:3000')).toBe('/app/files?doc=1')
    expect(withinWorkspace('http://localhost:30001/app', 'http://localhost:3000')).toBe('http://localhost:30001/app')
    expect(securely('http://example.at/a')).toBe('https://example.at/a')
  })
})
