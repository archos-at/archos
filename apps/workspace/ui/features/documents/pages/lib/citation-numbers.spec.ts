import { getSchema } from '@tiptap/core'
import { history, undo } from '@tiptap/pm/history'
import { Node as PageNode } from '@tiptap/pm/model'
import { EditorState, type Transaction } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { CitationNumbering, citationNumbersOf, firstCitationAt } from './citation-numbers'
import { PAGE_SCHEMA } from './page-schema'
import { pageContent, readPageSource } from './page-source'

const schema = getSchema(PAGE_SCHEMA)
const cite = (label: string, page: number): string => `:cite[${label}]{document="${label}.pdf" page="${page}"}`

function open(markdown: string) {
  const plugins = CitationNumbering.config.addProseMirrorPlugins?.call({} as never) ?? []
  let state = EditorState.create({ doc: PageNode.fromJSON(schema, pageContent(readPageSource(markdown))), plugins: [history(), ...plugins] })
  return {
    state: () => state,
    apply: (change: (state: EditorState) => Transaction) => void (state = state.apply(change(state))),
    undo: () => void undo(state, (tr) => void (state = state.apply(tr))),
    cited: () => citationNumbersOf(state).cited.map(({ number, citation }) => `${number} ${citation.label} ${citation.page}`),
  }
}

describe('the numbers of the sources of a page', () => {
  it('run in the order of first appearance, one number per source and place', () => {
    const page = open(`Eins${cite('B', 2)} zwei${cite('A', 1)}${cite('B', 2)}\n\n| a | b |\n| - | - |\n| drei${cite('B', 3)} | vier${cite('A', 1)} |`)
    expect(page.cited()).toEqual(['1 B 2', '2 A 1', '3 B 3'])
    expect([...citationNumbersOf(page.state()).byKey.values()]).toEqual([1, 2, 3])
  })

  it('follow a paragraph that moves, and come back with an undo', () => {
    const page = open(`Eins${cite('A', 1)}\n\nZwei${cite('B', 1)}`)
    page.apply(({ tr, doc }) => tr.insert(0, doc.child(1)).delete(doc.child(1).nodeSize + doc.child(0).nodeSize, doc.content.size + doc.child(1).nodeSize))
    expect(page.cited()).toEqual(['1 B 1', '2 A 1'])
    page.undo()
    expect(page.cited()).toEqual(['1 A 1', '2 B 1'])
  })

  it('stay the same object while only words change, so no marker draws again', () => {
    const page = open(`Eins${cite('A', 1)}`)
    const before = citationNumbersOf(page.state())
    page.apply(({ tr }) => tr.insertText('Noch ', 1))
    expect(citationNumbersOf(page.state())).toBe(before)
  })

  it('know where a source is cited first', () => {
    const page = open(`Eins${cite('A', 1)}\n\nZwei${cite('B', 1)}${cite('B', 1)}`)
    const { cited } = citationNumbersOf(page.state())
    expect(firstCitationAt(page.state().doc, cited[1]?.key ?? '')).toBe(12)
    expect(firstCitationAt(page.state().doc, 'gone')).toBeNull()
  })
})
