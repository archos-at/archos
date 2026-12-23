import type { PageView } from '@/lib/pages/page-wire'

const TAKES_TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable=false])'
const GIVES_UP_AFTER_MS = 10_000

let made: PageView | null = null
let typed = ''
let stopCatching: (() => void) | null = null

const endCatching = (): void => {
  stopCatching?.()
  stopCatching = null
}

function catchKey(event: KeyboardEvent): void {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.target instanceof Element && event.target.matches(TAKES_TYPING)) return
  if (event.key === 'Escape' || event.key === 'Tab') return endCatching()
  if (event.key === 'Backspace') typed = typed.slice(0, -1)
  else if (event.key === 'Enter') typed += event.repeat ? '' : '\n'
  else if (event.key.length === 1) typed += event.key
  else return
  event.preventDefault()
  event.stopPropagation()
}

/** Keeps what is typed between asking for a page and its title being there to take it. */
export function newPageAsked(): void {
  endCatching()
  made = null
  typed = ''
  const waiting = window.setTimeout(endCatching, GIVES_UP_AFTER_MS)
  window.addEventListener('keydown', catchKey, true)
  window.addEventListener('pointerdown', endCatching, true)
  stopCatching = () => {
    window.clearTimeout(waiting)
    window.removeEventListener('keydown', catchKey, true)
    window.removeEventListener('pointerdown', endCatching, true)
  }
}

export function newPageMade(page: PageView): void {
  made = page
}

export function newPageGivenUp(): void {
  endCatching()
  made = null
  typed = ''
}

export const pageJustMade = (documentId: string): PageView | null => (made?.id === documentId ? made : null)

/** The page as it was made opens once; from then on the server says what it holds. */
export function pageJustMadeOpened(documentId: string): void {
  window.setTimeout(() => {
    if (made?.id === documentId) made = null
  })
}

/** The first line names the page; `text` is null until Enter was pressed. */
export function takeTypedAhead(): { title: string; text: string | null } {
  endCatching()
  const [title = '', ...lines] = typed.split('\n')
  typed = ''
  return { title, text: lines.length > 0 ? lines.join(' ').trimStart() : null }
}
