import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { isRenderedFence } from '@/features/documents/pages/lib/page-elements'
import { CALLOUT_TONES, MAX_COLUMNS } from '@/lib/text/page-directives'
import { readPageSource } from '@/features/documents/pages/lib/page-source'
import { citationsIn } from '@/lib/text/page-citations'
import { PAGE_BLOCK_SYNTAX } from './block-syntax'

const HREF = '/app/projects/p1/files?doc=0f8fad5b-d9cb-469f-a165-70867728950e'
const [ordinary = '', ...own] = PAGE_BLOCK_SYNTAX.replaceAll('/app/…?doc=…', HREF).replace('<project id>', 'p1').replace('user_…', 'user_1').split('\n')
const sources = own.pop() ?? ''

const blocksOf = (markdown: string): JSONContent[] => readPageSource(markdown).blocks.map(({ content }) => content)
const typesIn = (content: JSONContent): string[] => [content.type ?? '', ...(content.content ?? []).flatMap(typesIn)]

describe('the block syntax an agent is taught', () => {
  it('reads as one real block after the other, none of them kept as raw source', () => {
    const blocks = blocksOf(own.join('\n'))
    expect(blocks.map(({ type }) => type)).toEqual(['callout', 'toggle', 'columns', 'pageCard', 'fileCard', 'fileCard', 'contents', 'openPoints', 'paragraph'])
    expect(blocks.flatMap(typesIn)).not.toContain('source')
  })

  it('knows a heading that folds away, and a file still missing from one that is here', () => {
    const blocks = blocksOf(own.join('\n'))
    expect(blocks.find(({ type }) => type === 'toggle')?.attrs).toEqual({ level: 2 })
    expect(blocks.filter(({ type }) => type === 'fileCard').map(({ attrs }) => attrs?.href)).toEqual([HREF, ''])
  })

  it('names a page and a colleague within a line', () => {
    const line = blocksOf(own.at(-1) ?? '')[0]?.content ?? []
    expect(line.find(({ type }) => type === 'documentLink')?.attrs).toEqual({ href: HREF, label: 'Title' })
    expect(line.find(({ type }) => type === 'person')?.attrs).toEqual({ user: 'user_1', label: 'Name' })
  })

  it('puts a source behind a sentence, by document or by address', () => {
    const [byDocument = '', byAddress = ''] = [...sources.matchAll(/`([^`]+)`/g)].map(([, written]) => written)
    const [cited] = citationsIn(`Die Breite beträgt 1,20 m.${byDocument}`)
    expect(cited).toMatchObject({ label: 'Title, clause, page', page: 5, clause: '3.1', quote: 'words exactly as printed' })
    expect(citationsIn(byDocument.replace(/document="[^"]*"/, byAddress))).toEqual([{ ...cited, document: null, url: 'https://…' }])
    const line = blocksOf(`Die Breite beträgt 1,20 m.${byDocument}`)[0]?.content ?? []
    expect(line.at(-1)).toEqual({ type: 'citation', attrs: { ...cited } })
  })

  it('names every tone, and as many columns as a page takes', () => {
    expect(PAGE_BLOCK_SYNTAX).toContain(`tone="${CALLOUT_TONES.join('|')}"`)
    expect(PAGE_BLOCK_SYNTAX).toContain(`2 to ${MAX_COLUMNS} of these`)
    for (const tone of CALLOUT_TONES) expect(blocksOf(`:::callout{tone="${tone}"}\ntext\n:::`)[0]?.attrs).toEqual({ tone, icon: null })
    expect(blocksOf(own.join('\n'))[0]?.attrs).toMatchObject({ icon: '📌' })
  })

  const ORDINARY: Record<string, readonly [markdown: string, type: string]> = {
    headings: ['## Dach', 'heading'],
    lists: ['- eins', 'bulletList'],
    '`- [ ]` tasks': ['- [ ] offen', 'taskList'],
    tables: ['| a |\n| - |\n| b |', 'table'],
    quotes: ['> Zitat', 'blockquote'],
    code: ['```ts\nconst a = 1\n```', 'codeBlock'],
    '`---`': ['---', 'horizontalRule'],
  }

  it.each(Object.entries(ORDINARY))('promises %s, which a page has a block for', (named, [markdown, type]) => {
    expect(ordinary).toContain(named)
    expect(blocksOf(markdown).map((block) => block.type)).toEqual([type])
  })

  it('says how a table sets its column widths', () => {
    expect(ordinary).toContain('100 characters long together, their lengths are its column widths')
    const [table] = blocksOf(`| a | b |\n| ${'-'.repeat(70)} | ${'-'.repeat(29)}: |\n| 1 | 2 |`)
    expect(table?.content?.[0]?.content?.map(({ attrs }) => attrs?.colwidth)).toEqual([[70], [30]])
  })

  it('promises formulas in a line and diagrams, which a page draws from their source', () => {
    expect(ordinary).toContain('$a^2$')
    expect(blocksOf('Fläche $a^2$')[0]?.content?.map(({ type }) => type)).toContain('inlineMath')
    expect(ordinary).toContain('```mermaid')
    expect(isRenderedFence('mermaid')).toBe(true)
  })
})
