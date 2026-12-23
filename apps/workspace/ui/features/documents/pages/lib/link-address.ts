import type { DocumentHit } from '@/lib/search/search-wire'

const PAGE_FILE = /\.(?:md|markdown)$/i
const INSIDE = /^\/(?![/\\])/
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const OPENABLE = /^(?:https?:|mailto:|tel:)/i
const LOOKS_LIKE_ADDRESS = /^[^\s/]+\.[a-z]{2,}(?:[/?#:]\S*)?$/i

export const isPageHit = ({ filename }: Pick<DocumentHit, 'filename'>): boolean => PAGE_FILE.test(filename)

export const titleOfHit = (hit: Pick<DocumentHit, 'filename' | 'name' | 'title'>): string => (isPageHit(hit) ? hit.name.replace(PAGE_FILE, '') : (hit.title ?? hit.name))

/** The address somebody wrote or pasted, null for words to search by. */
export function addressIn(typed: string): string | null {
  const value = typed.trim()
  if (INSIDE.test(value)) return value
  if (SCHEME.test(value)) return OPENABLE.test(value) ? value : null
  return LOOKS_LIKE_ADDRESS.test(value) ? `https://${value}` : null
}

export const leadsOutside = (href: string): boolean => OPENABLE.test(href)
