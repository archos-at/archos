import { Extension } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { findPassage } from '../../lib/passage-anchor'
import { findCitedWords } from '../../lib/cited-words'
import type { Passage } from '@/lib/annotations/passage-wire'
import { isFromOthers } from './edit-origin'
import { placeOf, wordsOf, type PagePlace, type PageWords } from './page-words'

export interface MarkedPassage {
  readonly id: string
  readonly passage: Passage
  readonly isLive: boolean
}

export interface ShownPassages {
  readonly marks: readonly MarkedPassage[]
  readonly openId: string | null
}

export interface PlacedPassages extends ShownPassages {
  readonly places: ReadonlyMap<string, PagePlace>
  readonly cited: PagePlace | null
}

type Change = { readonly kind: 'marks'; readonly shown: ShownPassages } | { readonly kind: 'cited'; readonly place: PagePlace | null }

interface Held extends PlacedPassages {
  readonly decorations: DecorationSet
}

const KEY = new PluginKey<Held>('pagePassages')
const NOTHING: Held = { marks: [], openId: null, places: new Map(), cited: null, decorations: DecorationSet.empty }
const DRAWN_WHOLE = new Set(['officeBlock'])

export const placedPassages = (state: EditorState): PlacedPassages => KEY.getState(state) ?? NOTHING

export function isPassageShownIn(state: EditorState, { from, to }: PagePlace): boolean {
  const { cited, openId, places } = placedPassages(state)
  const open = openId === null ? undefined : places.get(openId)
  return [cited, open].some((place) => place && place.from < to && place.to > from)
}

function decorationsAt(page: PageNode, place: PagePlace, look: string): Decoration[] {
  const around: Decoration[] = []
  page.nodesBetween(place.from, place.to, (node, pos) => {
    if (DRAWN_WHOLE.has(node.type.name) || (node.isLeaf && node.isBlock)) around.push(Decoration.node(pos, pos + node.nodeSize, { class: look }))
  })
  return [...around, Decoration.inline(place.from, place.to, { class: look })]
}

function drawn(page: PageNode, { marks, openId, places, cited }: PlacedPassages): DecorationSet {
  const all = marks.flatMap(({ id, isLive }) => {
    const place = places.get(id)
    return place ? decorationsAt(page, place, id === openId ? 'page-passage-open' : isLive ? 'page-passage' : 'page-passage-closed') : []
  })
  return DecorationSet.create(page, cited ? [...all, ...decorationsAt(page, cited, 'page-passage-cited')] : all)
}

const quoted = (words: PageWords, passage: Passage): PagePlace | null => {
  const span = findPassage(words.text, passage)
  return span && placeOf(words, span)
}

function follow(place: PagePlace, { mapping }: Pick<Transaction, 'mapping'>): PagePlace | null {
  const from = mapping.map(place.from, 1)
  const to = mapping.map(place.to, -1)
  return to > from ? { from, to } : null
}

function placedOn(page: PageNode, marks: readonly MarkedPassage[], kept: ReadonlyMap<string, PagePlace>, prefersQuote: boolean): Map<string, PagePlace> {
  let words: PageWords | null = null
  const places = new Map<string, PagePlace>()
  for (const { id, passage } of marks) {
    const held = kept.get(id) ?? null
    const place = held && !prefersQuote ? held : (quoted((words ??= wordsOf(page)), passage) ?? held)
    if (place) places.set(id, place)
  }
  return places
}

function next(tr: Transaction, held: Held): Held {
  const change = tr.getMeta(KEY) as Change | undefined
  if (!change && !tr.docChanged) return held
  const followed = new Map<string, PagePlace>()
  for (const [id, place] of held.places) {
    const moved = tr.docChanged ? follow(place, tr) : place
    if (moved) followed.set(id, moved)
  }
  const shown: ShownPassages = change?.kind === 'marks' ? change.shown : held
  const isTyped = tr.docChanged && !isFromOthers(tr)
  const cited = change?.kind === 'cited' ? change.place : held.cited && !isTyped ? follow(held.cited, tr) : null
  const passages: PlacedPassages = {
    marks: shown.marks,
    openId: shown.openId,
    places: placedOn(tr.doc, shown.marks, followed, change?.kind === 'marks' && shown.marks !== held.marks),
    cited,
  }
  return { ...passages, decorations: drawn(tr.doc, passages) }
}

const quietly = (state: EditorState, change: Change): Transaction => state.tr.setMeta(KEY, change).setMeta('addToHistory', false)

export const showMarks = (state: EditorState, shown: ShownPassages): Transaction => quietly(state, { kind: 'marks', shown })

export function showCited(state: EditorState, snippet: string | null): { transaction: Transaction; place: PagePlace | null } {
  const words = snippet === null ? null : wordsOf(state.doc)
  const span = words && snippet !== null ? findCitedWords(words.text, snippet) : null
  const place = words && span ? placeOf(words, span) : null
  return { transaction: quietly(state, { kind: 'cited', place }), place }
}

export const markAt = (state: EditorState, position: number): string | null => {
  const { marks, places } = placedPassages(state)
  const hit = marks.findLast(({ id }) => {
    const place = places.get(id)
    return place !== undefined && place.from <= position && position <= place.to
  })
  return hit?.id ?? null
}

export const Passages = Extension.create({
  name: 'pagePassages',
  addProseMirrorPlugins: () => [
    new Plugin<Held>({
      key: KEY,
      state: { init: () => NOTHING, apply: next },
      props: { decorations: (state) => KEY.getState(state)?.decorations },
    }),
  ],
})
