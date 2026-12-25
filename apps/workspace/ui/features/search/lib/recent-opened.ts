import type { SearchHit, SearchKind } from '@/lib/search/search-wire'
import { SEARCH_KINDS } from '@/lib/search/search-wire'
import { hitHref } from './search-hrefs'

export const RECENT_OPENED_STORAGE = 'search.opened'
export const recentOpenedKey = (owner: string): string => `${RECENT_OPENED_STORAGE}:${owner}`
export const RECENT_OPENED_MAX = 5
export const RECENT_PAGES_MAX = 8
export const openedOwner = (organizationId: string | null | undefined, userId: string): string => `${organizationId ?? ''}:${userId}`

export interface OpenedEntry {
  kind: SearchKind
  title: string
  projectName: string | null
  folderName: string | null
  officeShelf: boolean
  href: string
  /** A page the office writes in, not a file it stores. */
  page?: true
}

export function openedEntry(hit: SearchHit): OpenedEntry {
  const base = { kind: hit.kind, projectName: null, folderName: null, officeShelf: false }
  switch (hit.kind) {
    case 'document':
      return {
        ...base,
        title: hit.title ?? hit.name,
        projectName: hit.projectName,
        folderName: hit.folderName,
        officeShelf: hit.shelf === 'office_shelf',
        href: hitHref({ ...hit, passage: null }),
      }
    case 'decision':
      return { ...base, title: hit.statement, projectName: hit.projectName, href: hitHref(hit) }
    case 'annotation':
      return { ...base, title: hit.documentName, projectName: hit.projectName, officeShelf: hit.shelf === 'office_shelf', href: hitHref(hit) }
    case 'folder':
      return { ...base, title: hit.name, projectName: hit.projectName, officeShelf: hit.shelf === 'office_shelf', href: hitHref(hit) }
    case 'project':
      return { ...base, title: hit.name, href: hitHref(hit) }
    case 'conversation':
      return { ...base, title: hit.title, projectName: hit.projectName, href: hitHref(hit) }
  }
}

/** The newest entries, and behind them the newest pages, which plans and chats would otherwise push out. */
export function withOpened(list: readonly OpenedEntry[], entry: OpenedEntry): OpenedEntry[] {
  const before = list.find((other) => other.href === entry.href)
  const all = [before?.page ? { ...entry, page: before.page } : entry, ...list.filter((other) => other !== before)]
  const pages = new Set(all.filter(({ page }) => page).slice(0, RECENT_PAGES_MAX))
  return all.filter((each, index) => index < RECENT_OPENED_MAX || pages.has(each))
}

function isEntry(value: unknown): value is OpenedEntry {
  if (value === null || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  const text = (field: unknown): boolean => field === null || typeof field === 'string'
  return (
    SEARCH_KINDS.some((kind) => kind === entry.kind) &&
    typeof entry.title === 'string' &&
    typeof entry.href === 'string' &&
    entry.href.startsWith('/app/') &&
    text(entry.projectName) &&
    text(entry.folderName) &&
    typeof entry.officeShelf === 'boolean' &&
    (entry.page === undefined || entry.page === true)
  )
}

function readStored(owner: string): OpenedEntry[] {
  try {
    const raw = window.localStorage.getItem(recentOpenedKey(owner))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(isEntry) : []
  } catch {
    return []
  }
}

export const readRecentOpened = (owner: string): OpenedEntry[] => readStored(owner).slice(0, RECENT_OPENED_MAX)

export const readRecentPages = (owner: string): OpenedEntry[] => readStored(owner).filter(({ page }) => page).slice(0, RECENT_PAGES_MAX)

export function rememberOpened(owner: string, entry: OpenedEntry): OpenedEntry[] {
  const next = withOpened(readStored(owner), entry)
  try {
    window.localStorage.setItem(recentOpenedKey(owner), JSON.stringify(next))
  } catch {
    // Storage blocked or full: the hit still opens, it is just not remembered.
  }
  return next.slice(0, RECENT_OPENED_MAX)
}
