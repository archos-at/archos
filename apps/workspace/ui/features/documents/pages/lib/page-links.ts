import type { EditorView } from '@tiptap/pm/view'
import { isPlainClick } from '@/shared/utils/plain-click'
import { leadsOutside } from './link-address'

const IN_APP = /^\/app(?:[/?#]|$)/

const DOUBLE_CLICK_MS = 300

const waiting = new WeakMap<EditorView, number>()

/** The first click of two looks like one alone, so a mouse waits; a finger and a key mean it at once. */
function openAfter(view: EditorView, event: MouseEvent, open: () => void): void {
  const isMouse = event.detail > 0 && (event as Partial<PointerEvent>).pointerType !== 'touch'
  if (isMouse) waiting.set(view, window.setTimeout(open, DOUBLE_CLICK_MS))
  else open()
}

const leadsSomewhere = (href: string): boolean => IN_APP.test(href) || leadsOutside(href)

export function openLink(href: string, openDocument: (href: string) => void): void {
  if (IN_APP.test(href)) openDocument(href)
  else if (leadsOutside(href)) window.open(href, '_blank', 'noopener,noreferrer')
}

const wordsAreSelected = (view: EditorView): boolean => view.editable && !view.state.selection.empty

/** A click on a link in the text goes where it points; two select its word, and one that marks words or asks the browser for a tab is left alone. */
export function followLink(view: EditorView, event: MouseEvent, openDocument: (href: string) => void): boolean {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null
  window.clearTimeout(waiting.get(view))
  if (!link || link.closest('[data-node-view-wrapper]') || !isPlainClick(event)) return false
  const href = link.getAttribute('href') ?? ''
  const isOpened = event.detail < 2 && !wordsAreSelected(view)
  if (isOpened && leadsSomewhere(href)) openAfter(view, event, () => openLink(href, openDocument))
  else if (view.editable) return false
  event.preventDefault()
  return true
}
