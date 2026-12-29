'use client'

import { useState } from 'react'
import { listServerFiles, type ServerEntry, type ServerListing } from '@/adapters/api/file-server-client'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { readListing, seenListing } from '../lib/listings'
import { namedLike } from '../lib/named-like'
import { useLoaded, type Loaded } from './use-loaded'

const TYPING_MS = 300

/** A server that is known to be away is not asked: once it is back, the question is another one. */
const NEVER = new Promise<never>(() => undefined)

export interface ServerFolder extends Loaded<ServerListing> {
  /** The words the shown rows were found with; empty for the folder’s own list. */
  words: string
  /** The server has not answered these words yet: the rows are what is known of them, or `stale` ones from before. */
  searching: boolean
  stale: boolean
  more: { has: boolean; loading: boolean; failed: boolean; load: () => void }
}

interface Rest {
  of: ServerListing
  entries: readonly ServerEntry[]
  next: number | null
  loading: boolean
  failed: boolean
}

export function useServerFolder(projectId: string, path: string, query: string, reachable: boolean): ServerFolder {
  const words = query.trim()
  const rested = useDebouncedValue(words, TYPING_MS)
  const listed = { projectId, path, words: words && rested }
  const first = useLoaded(JSON.stringify([projectId, path, listed.words, reachable]), (signal) => (reachable ? readListing(listed, signal) : NEVER), { known: seenListing(listed) })
  const [held, setRest] = useState<Rest | null>(null)
  const [shown, setShown] = useState<ServerListing | null>(null)
  const { data } = first
  if (data && data !== shown) setShown(data)
  const rest = held !== null && held.of === data ? held : null
  const next = rest ? rest.next : (data?.next_offset ?? null)

  const load = (): void => {
    if (!data || next === null || rest?.loading) return
    const before: Rest = rest ?? { of: data, entries: [], next, loading: false, failed: false }
    const settle = (change: Partial<Rest>): void => setRest((now) => (now?.of === data ? { ...now, loading: false, ...change } : now))
    setRest({ ...before, loading: true, failed: false })
    listServerFiles(projectId, { path, nameContains: listed.words || undefined, offset: next }).then(
      (page) => settle({ entries: [...before.entries, ...page.entries], next: page.next_offset ?? null }),
      () => settle({ failed: true })
    )
  }

  const searching = words !== '' && first.problem === null && (words !== listed.words || data === null)
  const before = data ?? shown
  const known = searching && before ? namedLike(before, words) : null
  return {
    ...first,
    data: searching ? (known ?? before) : data && rest ? { ...data, entries: [...data.entries, ...rest.entries] } : data,
    words,
    searching,
    stale: searching && known === null,
    more: { has: !searching && next !== null, loading: rest?.loading ?? false, failed: rest?.failed ?? false, load },
  }
}
