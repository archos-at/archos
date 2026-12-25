import { create } from 'zustand'
import type { CreatePageRequest, PageView } from '@/lib/pages/page-wire'

const TAKES_TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable=false])'
const GIVES_UP_AFTER_MS = 10_000

export type NewPageShelf = NonNullable<CreatePageRequest['scope']> | 'project'

export interface TypedAhead {
  readonly title: string
  readonly text: string | null
}

interface NewPageOpening {
  /** Set while the empty sheet stands on the screen in place of the page to come. */
  readonly shownOn: NewPageShelf | null
  readonly pageId: string | null
  readonly typed: string
}

const NOTHING: NewPageOpening = { shownOn: null, pageId: null, typed: '' }

export const useNewPageOpening = create<NewPageOpening>(() => NOTHING)

let made: PageView | null = null
let stopCatching: (() => void) | null = null

const endCatching = (): void => {
  stopCatching?.()
  stopCatching = null
}

export const typeAhead = (typed: string): void => useNewPageOpening.setState({ typed })

export function linesOf(typed: string): TypedAhead {
  const [title = '', ...lines] = typed.split('\n')
  return { title, text: lines.length > 0 ? lines.join('\n').trimStart() : null }
}

export function newPageSheetLeft(): void {
  endCatching()
  useNewPageOpening.setState({ shownOn: null })
}

function catchKey(event: KeyboardEvent): void {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.target instanceof Element && event.target.matches(TAKES_TYPING)) return
  if (event.key === 'Escape') return newPageSheetLeft()
  if (event.key === 'Tab') return endCatching()
  const { typed } = useNewPageOpening.getState()
  if (event.key === 'Backspace') typeAhead(typed.slice(0, -1))
  else if (event.key === 'Enter') typeAhead(typed + (event.repeat ? '' : '\n'))
  else if (event.key.length === 1) typeAhead(typed + event.key)
  else return
  event.preventDefault()
  event.stopPropagation()
}

/** Keeps what is typed between asking for a page and its title being there to take it. */
export function newPageAsked(shownOn: NewPageShelf | null = null): void {
  endCatching()
  made = null
  useNewPageOpening.setState({ ...NOTHING, shownOn })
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
  useNewPageOpening.setState({ pageId: page.id })
}

export function newPageGivenUp(): TypedAhead {
  endCatching()
  made = null
  const { typed } = useNewPageOpening.getState()
  useNewPageOpening.setState(NOTHING)
  return linesOf(typed)
}

export const pageJustMade = (documentId: string): PageView | null => (made?.id === documentId ? made : null)

/** The page as it was made opens once; from then on the server says what it holds. */
export function pageJustMadeOpened(documentId: string): void {
  window.setTimeout(() => {
    if (made?.id !== documentId) return
    made = null
    newPageSheetLeft()
  })
}

export function takeTypedAhead(): TypedAhead {
  const { typed } = useNewPageOpening.getState()
  newPageSheetLeft()
  typeAhead('')
  return linesOf(typed)
}
