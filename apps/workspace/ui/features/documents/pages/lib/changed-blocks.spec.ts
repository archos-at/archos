import { getSchema } from '@tiptap/core'
import { Node as PageNode } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { changesOfPage } from './changed-blocks'
import { changesBetween } from './page-merge'
import { PAGE_SCHEMA } from './page-schema'
import { pageContent, readPageSource } from './page-source'

const schema = getSchema(PAGE_SCHEMA)

function shown(before: string, now: string): string[] {
  const [old, current] = [before, now].map((markdown) => {
    const source = readPageSource(markdown)
    return { page: PageNode.fromJSON(schema, pageContent(source)), raws: source.blocks.map(({ raw }) => raw) }
  }) as [{ page: PageNode; raws: string[] }, { page: PageNode; raws: string[] }]
  return changesOfPage(old.page, current.page, changesBetween(old.raws, current.raws)).map((change) =>
    change.kind === 'gone' ? `- ${change.text}` : `+ ${current.page.nodeAt(change.from)?.textContent} (${current.page.nodeAt(change.from)?.type.name}, ${change.to - change.from === current.page.nodeAt(change.from)?.nodeSize})`
  )
}

describe('what changed on a page', () => {
  it('marks a new block and shows the words that left', () => {
    expect(shown('eins\n\nzwei\n', 'eins\n\ndrei\n\nvier\n')).toEqual(['- zwei', '+ drei (paragraph, true)', '+ vier (paragraph, true)'])
  })

  it('marks the one item of a list that changed', () => {
    expect(shown('- [ ] Statik klären\n- [ ] Gerüst anfragen\n', '- [ ] Statik klären\n- [ ] Gerüst bei zwei Firmen anfragen\n')).toEqual([
      '- Gerüst anfragen',
      '+ Gerüst bei zwei Firmen anfragen (taskItem, true)',
    ])
  })

  it('marks a ticked item and one added at the end', () => {
    expect(shown('- [ ] a\n- [ ] b\n', '- [x] a\n- [ ] b\n- [ ] c\n')).toEqual(['- a', '+ a (taskItem, true)', '+ c (taskItem, true)'])
  })

  it('marks a list that became another kind as a whole', () => {
    expect(shown('- a\n- b\n', '1. a\n2. b\n')).toEqual(['- a\nb', '+ ab (orderedList, true)'])
  })
})
