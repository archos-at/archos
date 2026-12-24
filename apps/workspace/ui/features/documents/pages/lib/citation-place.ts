import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { CITATION, type PageCitation } from './page-citations'

const NEEDS_NO_BLANK = /^(?:$|[\s.,;:!?…)\]])/
const LEAF = '\uFFFC'

/** Puts a citation right behind the word before the caret, in place of the blank that called the menu unless the next word needs it. */
export function placeCitation(editor: Editor, citation: PageCitation): void {
  const { state, view } = editor
  const { $to } = state.selection
  const line = $to.parent
  const before = line.textBetween(0, $to.parentOffset, undefined, LEAF)
  const after = line.textBetween($to.parentOffset, line.content.size, undefined, LEAF)
  const word = $to.pos - (before.trim() === '' ? 0 : before.length - before.trimEnd().length)
  const node = state.schema.nodes[CITATION]?.create(citation)
  if (node) view.dispatch(state.tr.replaceWith(word, NEEDS_NO_BLANK.test(after) ? $to.pos : word, node))
  view.focus()
}

export function changeCitation(editor: Editor, at: number | undefined, citation: PageCitation): void {
  const { state, view } = editor
  if (at !== undefined && state.doc.nodeAt(at)?.type.name === CITATION) view.dispatch(state.tr.setNodeMarkup(at, undefined, citation, state.doc.nodeAt(at)?.marks))
  view.focus()
}

/** From a citation the caret walked onto, the keyboard goes on into its marker. */
export function enterCitation(editor: Editor): boolean {
  const { selection } = editor.state
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== CITATION) return false
  const element = editor.view.nodeDOM(selection.from)
  const marker = element instanceof HTMLElement ? element.querySelector('button') : null
  marker?.focus({ preventScroll: true })
  return marker !== null
}

export type PlaceWritten = (place: Pick<PageCitation, 'page' | 'clause'>) => string[]

export const labelOf = (title: string, place: Pick<PageCitation, 'page' | 'clause'>, written: PlaceWritten): string => [title, ...written(place)].join(', ')

/** The name of the source alone, where its label was made of name and place. */
export function titleIn({ label, page, clause }: PageCitation, written: PlaceWritten): string {
  const place = `, ${written({ page, clause }).join(', ')}`
  return label.endsWith(place) && label.length > place.length ? label.slice(0, -place.length) : label
}

const PLAIN = /^http:\/\//i
export const securely = (address: string): string => address.replace(PLAIN, 'https://')

export const withinWorkspace = (address: string, origin: string): string => (address.startsWith(`${origin}/`) ? address.slice(origin.length) : address)
