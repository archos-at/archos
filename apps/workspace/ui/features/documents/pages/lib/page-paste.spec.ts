import { getSchema } from '@tiptap/core'
import { Node as PageNode } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { pastedHtml, pastedText } from './page-paste'
import { PAGE_SCHEMA } from './page-schema'
import { pageContent, readPageSource } from './page-source'

const schema = getSchema(PAGE_SCHEMA)
const within = (markdown: string) => PageNode.fromJSON(schema, pageContent(readPageSource(markdown))).resolve(1)
const paste = (text: string, into = 'Text', plain = false) => pastedText(text, within(into), plain, schema)

describe('text pasted into a page', () => {
  it('becomes the elements it describes', () => {
    const slice = paste('# Dach\r\n\r\n- eins\r\n- zwei\r\n\r\n> Zitat')
    expect(slice?.content.content.map(({ type }) => type.name)).toEqual(['heading', 'bulletList', 'blockquote'])
    expect(slice?.openStart).toBe(0)
  })

  it('joins the line it is pasted into when it is one line', () => {
    const slice = paste('**fett** weiter')
    expect(slice?.openStart).toBe(1)
    expect(slice?.content.firstChild?.firstChild?.marks[0]?.type.name).toBe('bold')
  })

  it('keeps every line a line of its own', () => {
    const slice = paste('Gerüst steht\nFenster kommen am Montag  \n  Estrich offen\n\n- eins\n- zwei')
    expect(slice?.content.content.map(({ type, textContent }) => [type.name, textContent])).toEqual([
      ['paragraph', 'Gerüst steht'],
      ['paragraph', 'Fenster kommen am Montag'],
      ['paragraph', 'Estrich offen'],
      ['bulletList', 'einszwei'],
    ])
  })

  it('becomes a table when its columns are apart by tabs', () => {
    const table = paste('Raum\tFläche\nBüro 1|2\t18,4\nLager\t\n')?.content.firstChild
    expect(table?.type.name).toBe('table')
    expect(table?.children.map((row) => row.children.map((cell) => cell.textContent))).toEqual([
      ['Raum', 'Fläche'],
      ['Büro 1|2', '18,4'],
      ['Lager', ''],
    ])
    expect(paste('Raum\tFläche')?.content.firstChild?.type.name).toBe('paragraph')
    expect(paste('Raum\tFläche\nBüro')?.content.childCount).toBe(2)
  })

  it('keeps bullets and tasks of one list apart instead of showing their source', () => {
    const slice = paste('- Gerüst\n- [ ] Fenster bestellen\n- [x] Estrich\n- Dach')
    expect(slice?.content.content.map(({ type, childCount }) => [type.name, childCount])).toEqual([
      ['bulletList', 1],
      ['taskList', 2],
      ['bulletList', 1],
    ])
  })

  it('stays as it is in code, on a plain paste and when there is nothing in it', () => {
    expect(paste('# Dach', '```\ncode\n```')).toBeNull()
    expect(paste('# Dach', 'Text', true)).toBeNull()
    expect(paste('  \n ')).toBeNull()
  })
})

it('drops pictures of other sites from pasted content, counts them and keeps our own', () => {
  const { html, leftOut } = pastedHtml('<p>a<img src="https://other.example/x.png"><img src="//other.example/y.png"><img src="/\\other.example/z.png"><img src="/api/documents/d/image"><img src="https://office.example/api/documents/e/image"></p>', 'https://office.example')
  expect(html).toBe('<p>a</p><img src="/api/documents/d/image"><img src="/api/documents/e/image">')
  expect(leftOut).toBe(3)
})
