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

  it('stays as it is in code, on a plain paste and when there is nothing in it', () => {
    expect(paste('# Dach', '```\ncode\n```')).toBeNull()
    expect(paste('# Dach', 'Text', true)).toBeNull()
    expect(paste('  \n ')).toBeNull()
  })
})

it('drops pictures of other sites from pasted content and keeps our own', () => {
  const pasted = pastedHtml('<p>a<img src="https://other.example/x.png"><img src="//other.example/y.png"><img src="/\\other.example/z.png"><img src="/api/documents/d/image"></p>')
  expect(pasted).toBe('<p>a<img src="/api/documents/d/image"></p>')
})
