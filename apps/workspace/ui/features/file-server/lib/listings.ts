import { listServerFiles, type ServerListing } from '@/adapters/api/file-server-client'

export interface Listed {
  projectId: string
  path: string
  /** Empty for what lies directly in the folder. */
  words: string
}

const KEPT_LISTINGS = 60
const STILL_FRESH_MS = 10_000
const JUST_READ_MS = 1_000

interface Seen {
  listing: ServerListing
  at: number
}

const seen = new Map<string, Seen>()
const onTheirWay = new Map<string, Promise<ServerListing>>()
const keyOf = ({ projectId, path, words }: Listed): string => JSON.stringify([projectId, path, words])

/** What a folder held when it was last looked at. */
export const seenListing = (listed: Listed): ServerListing | null => seen.get(keyOf(listed))?.listing ?? null

export const forgetListings = (): void => {
  seen.clear()
  onTheirWay.clear()
}

function remember(key: string, listing: ServerListing): ServerListing {
  seen.delete(key)
  seen.set(key, { listing, at: Date.now() })
  for (const oldest of [...seen.keys()].slice(0, Math.max(0, seen.size - KEPT_LISTINGS))) seen.delete(oldest)
  return listing
}

export function readListing(listed: Listed, signal?: AbortSignal): Promise<ServerListing> {
  const key = keyOf(listed)
  const { projectId, path, words } = listed
  const last = seen.get(key)
  if (last && Date.now() - last.at < JUST_READ_MS) return Promise.resolve(last.listing)
  return onTheirWay.get(key) ?? listServerFiles(projectId, { path, nameContains: words || undefined }, signal).then((listing) => remember(key, listing))
}

/** Reads a folder somebody is about to open. Whoever opens it meanwhile waits for the same answer. */
export function readAhead(projectId: string, path: string): void {
  const listed = { projectId, path, words: '' }
  const key = keyOf(listed)
  if (onTheirWay.has(key) || Date.now() - (seen.get(key)?.at ?? 0) < STILL_FRESH_MS) return
  const answer = readListing(listed)
  onTheirWay.set(key, answer)
  const arrived = (): boolean => onTheirWay.delete(key)
  answer.then(arrived, arrived)
}
