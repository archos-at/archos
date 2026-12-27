import { generateHTML, generateJSON, getSchema, getText, getTextSerializersFromSchema } from '@tiptap/core'
import { Node as PageNode } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { citationKey, citationsIn } from '@/lib/text/page-citations'
import { CITATION, writtenCitation, type PageCitation } from './page-citations'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource } from './page-source'
import { wordsOf } from './page-words'

const schema = getSchema(PAGE_SCHEMA)
const pageOf = (markdown: string): PageNode => PageNode.fromJSON(schema, pageContent(readPageSource(markdown)))
const written = (page: PageNode): string => new PageText().write(page)

function citationsOf(page: PageNode): PageCitation[] {
  const found: PageCitation[] = []
  page.descendants((node) => void (node.type.name === CITATION && found.push(node.attrs as PageCitation)))
  return found
}

const PLACE: PageCitation = { label: 'Leitfaden, S. 5', document: 'leitfaden.pdf', url: null, page: 5, clause: '3.1', quote: null }

const withQuote = (quote: string): PageCitation => ({ ...PLACE, quote })
const NASTY: Record<string, PageCitation> = {
  'quotation marks': withQuote('Der "tragende" Bauteil heißt \'Wand\' und „Decke“'),
  braces: withQuote('Fläche {A} und }offen{'),
  brackets: { ...PLACE, label: 'Plan [EG] 1:50', quote: 'laut [1] und ](x)' },
  'half a bracket': { ...PLACE, label: 'Plan ]EG[ *neu* _alt_ $5$ a|b' },
  'code marks': withQuote('die `Wand` und noch ein ` allein'),
  'a pipe': withQuote('a | b'),
  'written references': withQuote('R&amp;D &quot;x&quot; & Co &lt;b>'),
  backslashes: withQuote(String.raw`C:\Pläne\EG und \" am Ende \ `.trim()),
  'html and links': withQuote('<b>fett</b> [x](https://example.at) https://example.at/a?b=c&d=e'),
  'an address': { ...PLACE, document: null, url: 'https://example.at/a?b=1&c=(2)#d', page: null, clause: null },
}

describe('a citation in the text of a page', () => {
  it.each(Object.entries(NASTY))('keeps %s, in a sentence and in a table', (_name, citation) => {
    for (const markdown of [`Die Wand${writtenCitation(citation)} hält.\n`, `| a | b |\n| - | - |\n| Wand${writtenCitation(citation)} | x |\n`]) {
      const page = pageOf(markdown)
      expect(citationsOf(page)).toEqual([citation])
      expect(written(page)).toBe(markdown)
      expect(citationsIn(written(page)).map(citationKey)).toEqual([citationKey(citation)])
    }
  })

  it.each(['siehe:', String.raw`siehe \\`])('still reads as one behind %j', (before) => {
    const page = pageOf('Wand')
    const text = schema.text(before)
    const moved = page.copy(page.content.replaceChild(0, schema.nodes.paragraph!.create(null, [text, schema.nodes[CITATION]!.create(PLACE)])))
    const markdown = written(moved)
    expect(citationsOf(pageOf(markdown))).toEqual([PLACE])
    expect(pageOf(markdown).textBetween(0, moved.content.size)).toContain(before)
    expect(citationsIn(markdown)).toEqual([PLACE])
  })

  it.each([':cite[Leitfaden]', ':cite[Leitfaden]{page="5"}', ':cite[]{document="a.pdf"}', ':cite[x]{url="javascript:alert(1)"}', 'Punkt 6. [S45]'])('leaves %j as it is written', (words) => {
    const page = pageOf(`Wand ${words} hält.`)
    expect(citationsOf(page)).toEqual([])
    expect(page.textContent).toContain(words)
  })

  it('stands in a bold sentence without cutting it in two', () => {
    const markdown = `**Die Wand${writtenCitation(PLACE)} hält.**\n`
    expect(written(pageOf(markdown))).toBe(markdown)
  })

  it('goes to another page through the clipboard with all it states', () => {
    const html = generateHTML(pageOf(`Wand${writtenCitation(NASTY['quotation marks']!)}`).toJSON(), PAGE_SCHEMA)
    const pasted = PageNode.fromJSON(schema, generateJSON(html, PAGE_SCHEMA))
    expect(citationsOf(pasted)).toEqual([NASTY['quotation marks']])
  })

  it('takes no element from elsewhere that names no source', () => {
    const page = generateJSON('<p>Wand<span data-page-element="citation" data-label=\'"x"\' data-url=\'"javascript:alert(1)"\'></span></p>', PAGE_SCHEMA)
    expect(JSON.stringify(page)).not.toContain(CITATION)
  })

  it('reads as its name in brackets where only text is taken', () => {
    const page = pageOf(`Wand${writtenCitation(PLACE)}.`)
    expect(getText(page, { textSerializers: getTextSerializersFromSchema(schema) })).toBe('Wand [Leitfaden, S. 5].')
  })

  it('says nothing among the words a remark is held by', () => {
    expect(wordsOf(pageOf(`Die Wand${writtenCitation(PLACE)} hält.`)).text).toBe('Die Wand hält.')
  })
})
