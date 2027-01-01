import { readStored, writeStored } from './stored-values'

export const PAGES_LEFT_KEY = 'documents.pagesLeft'
export const PAGES_LEFT_KEPT = 100

type PageLeft = readonly [documentId: string, page: number]

const isPageLeft = (entry: unknown): entry is PageLeft =>
  Array.isArray(entry) && typeof entry[0] === 'string' && Number.isInteger(entry[1]) && entry[1] > 1

function pagesLeft(): PageLeft[] {
  try {
    const parsed: unknown = JSON.parse(readStored(PAGES_LEFT_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isPageLeft) : []
  } catch {
    return []
  }
}

/** The page this browser last showed of a document, or null for its first. */
export const pageLeftAt = (documentId: string): number | null => pagesLeft().find(([id]) => id === documentId)?.[1] ?? null

/** Holds the newest documents only; a first page needs no memory. */
export function leavePageAt(documentId: string, page: number): void {
  const others = pagesLeft().filter(([id]) => id !== documentId)
  const kept: PageLeft[] = page > 1 ? [[documentId, page], ...others] : others
  writeStored(PAGES_LEFT_KEY, JSON.stringify(kept.slice(0, PAGES_LEFT_KEPT)))
}
