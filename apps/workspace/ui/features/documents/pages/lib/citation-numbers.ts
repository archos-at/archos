import { Extension } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { CITATION, citationKey, citationOfElement, type PageCitation } from './page-citations'

export interface NumberedCitation {
  readonly number: number
  readonly key: string
  readonly citation: PageCitation
}

export interface CitationNumbers {
  readonly cited: readonly NumberedCitation[]
  readonly byKey: ReadonlyMap<string, number>
}

const NONE: CitationNumbers = { cited: [], byKey: new Map() }
const KEY = new PluginKey<CitationNumbers>('pageCitationNumbers')

function numbered(page: PageNode): CitationNumbers {
  const byKey = new Map<string, number>()
  const cited: NumberedCitation[] = []
  page.descendants((node) => {
    const citation = node.type.name === CITATION ? citationOfElement(node) : null
    if (!citation) return
    const key = citationKey(citation)
    if (byKey.has(key)) return
    byKey.set(key, cited.length + 1)
    cited.push({ number: cited.length + 1, key, citation })
  })
  return cited.length === 0 ? NONE : { cited, byKey }
}

const isSame = (one: CitationNumbers, other: CitationNumbers): boolean =>
  one.cited.length === other.cited.length && one.cited.every(({ key, citation }, index) => key === other.cited[index]?.key && citation.label === other.cited[index]?.citation.label)

export const citationNumbersOf = (state: EditorState): CitationNumbers => KEY.getState(state) ?? NONE

/** Where the source of this key is cited first, as the page stands now. */
export function firstCitationAt(page: PageNode, key: string): number | null {
  let place: number | null = null
  page.descendants((node, pos) => {
    if (place !== null) return false
    const citation = node.type.name === CITATION ? citationOfElement(node) : null
    if (citation && citationKey(citation) === key) place = pos
    return place === null
  })
  return place
}

export const CitationNumbering = Extension.create({
  name: 'pageCitationNumbers',
  addProseMirrorPlugins: () => [
    new Plugin<CitationNumbers>({
      key: KEY,
      state: {
        init: (_config, { doc }) => numbered(doc),
        apply: (tr, held) => {
          if (!tr.docChanged) return held
          const next = numbered(tr.doc)
          return isSame(held, next) ? held : next
        },
      },
    }),
  ],
})
