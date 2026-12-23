import type { EditorView } from '@tiptap/pm/view'
import { isPlainClick } from '@/shared/utils/plain-click'

const IN_APP = /^\/app(?:[/?#]|$)/
const OUTSIDE = /^(?:https?|mailto|tel):/i

const wordsAreSelected = (view: EditorView): boolean => view.editable && !view.state.selection.empty

/** A click on a link in the text goes where it points; one that marks words, or asks the browser for a tab, is left alone. */
export function followLink(view: EditorView, event: MouseEvent, openDocument: (href: string) => void): boolean {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!link || link.closest('[data-node-view-wrapper]') || !isPlainClick(event) || wordsAreSelected(view)) return false
  const href = link.getAttribute('href') ?? ''
  if (IN_APP.test(href)) openDocument(href)
  else if (OUTSIDE.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
  else return false
  event.preventDefault()
  return true
}
