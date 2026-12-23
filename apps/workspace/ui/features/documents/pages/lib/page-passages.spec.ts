import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { FROM_OTHERS } from './edit-origin'
import { peopleNamedIn } from '@/lib/pages/named-people'
import { Passages, markAt, placedPassages, showCited, showMarks, type MarkedPassage } from './page-passages'
import { PAGE_SCHEMA } from './page-schema'
import { pageContent, readPageSource } from './page-source'

const HEIGHT = 'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.'

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  editor = new Editor({ element: document.createElement('div'), extensions: [...PAGE_SCHEMA, Passages], content: pageContent(readPageSource(markdown)) })
  return editor
}
const quote = (exact: string, id = 'one'): MarkedPassage => ({ id, passage: { exact, prefix: '', suffix: '' }, isLive: true })
const mark = (page: Editor, ...marks: MarkedPassage[]): void => page.view.dispatch(showMarks(page.state, { marks, openId: null }))
const marked = (page: Editor, id = 'one'): string | null => {
  const place = placedPassages(page.state).places.get(id)
  return place ? page.state.doc.textBetween(place.from, place.to) : null
}
const at = (page: Editor, words: string): number => 1 + page.state.doc.textContent.indexOf(words)

afterEach(() => {
  editor?.destroy()
  editor = null
})

describe('a marked passage of a page', () => {
  it('stands on the words it quotes and is found from a click on them', () => {
    const page = open(HEIGHT)
    mark(page, quote('2,50 m'))
    expect(marked(page)).toBe('2,50 m')
    expect(page.view.dom.querySelector('.page-passage')?.textContent).toBe('2,50 m')
    expect(markAt(page.state, at(page, '50 m'))).toBe('one')
    expect(markAt(page.state, at(page, 'Erdgeschoss'))).toBeNull()
  })

  it('keeps standing while someone rewrites the words inside it', () => {
    const page = open(HEIGHT)
    mark(page, quote('beträgt 2,50 m im'))
    const start = at(page, '2,50')
    page.commands.insertContentAt({ from: start, to: start + 4 }, '2,60')
    expect(marked(page)).toBe('beträgt 2,60 m im')
  })

  it('goes when its words go, and is back once they are', () => {
    const page = open(`${HEIGHT}\n\nEnde.`)
    mark(page, quote('Raumhöhe'))
    const start = at(page, 'Raumhöhe')
    page.commands.deleteRange({ from: start, to: start + 8 })
    expect(marked(page)).toBeNull()
    page.commands.insertContentAt(start, 'Raumhöhe')
    expect(marked(page)).toBe('Raumhöhe')
  })

  it('takes the place of its new quote when the stored one follows a rewording', () => {
    const page = open('Erst A, dann B.')
    mark(page, quote('Erst A'))
    mark(page, quote('dann B'))
    expect(marked(page)).toBe('dann B')
  })

  it('leaves the text and the undo history alone', () => {
    const page = open(HEIGHT)
    const before = page.state.doc
    mark(page, quote('Raumhöhe'))
    expect(page.state.doc.eq(before)).toBe(true)
  })
})

describe('the cited passage of a page', () => {
  it('is shown, and stays while others edit around it', () => {
    const page = open(`${HEIGHT}\n\nEnde.`)
    const { transaction, place } = showCited(page.state, 'Die **Raumhöhe** beträgt 2,50 m')
    page.view.dispatch(transaction)
    expect(place && page.state.doc.textBetween(place.from, place.to)).toBe('Die Raumhöhe beträgt 2,50 m')
    page.view.dispatch(page.state.tr.insertText('Neu: ', 1).setMeta(FROM_OTHERS, true))
    const { cited } = placedPassages(page.state)
    expect(cited && page.state.doc.textBetween(cited.from, cited.to)).toBe('Die Raumhöhe beträgt 2,50 m')
  })

  it.each([
    ['a sentence', 'Die **Raumhöhe** prüft :person[Anna Weber]{user="user_anna"} bis [Freitag](/app/files?doc=1).'],
    ['a table', '| Punkt | Wer |\n| --- | --- |\n| Lift | :person[Anna Weber]{user="user_anna"} |'],
    ['a line too long to quote whole', `${'Vorher steht viel Text. '.repeat(30)}Das prüft :person[Anna Weber]{user="user_anna"} morgen. ${'Danach auch. '.repeat(30)}`],
  ])('is found from the line an inbox row quotes, in %s', (_, line) => {
    const page = open(`Oben.\n\n${line}\n\nUnten.`)
    const { place } = showCited(page.state, peopleNamedIn(line)[0]?.excerpt ?? '')
    const cited = place ? page.state.doc.slice(place.from, place.to).content : null
    const named: unknown[] = []
    cited?.descendants((node) => void (node.type.name === 'person' && named.push(node.attrs.user)))
    expect(named).toEqual(['user_anna'])
  })

  it('is over once the reader starts writing', () => {
    const page = open(HEIGHT)
    page.view.dispatch(showCited(page.state, 'Raumhöhe').transaction)
    page.commands.insertContentAt(1, 'Neu: ')
    expect(placedPassages(page.state).cited).toBeNull()
  })

  it('is missing where the page no longer says it', () => {
    const page = open(HEIGHT)
    expect(showCited(page.state, 'Die Tiefgarage hat zwölf Stellplätze.').place).toBeNull()
  })
})
