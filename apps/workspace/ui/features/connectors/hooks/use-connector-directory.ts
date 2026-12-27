'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { searchDirectory } from '@/adapters/api/connectors-client'
import type { DirectoryEntry } from '@/lib/connectors/wire'

export interface FoundServices {
  /** Counts the answers: a page asked for with an earlier one does not belong to this one. */
  round: number
  query: string
  entries: DirectoryEntry[]
  /** How many the server has handed out, repeated ones included: where the next page starts. */
  read: number
  more: boolean
  readAt: string | null
  paging: 'idle' | 'loading' | 'failed'
}

export interface ConnectorDirectorySearch {
  found: FoundServices | null
  failed: boolean
  retry: () => void
  loadMore: () => void
}

const withoutRepeats = (entries: readonly DirectoryEntry[]): DirectoryEntry[] => [
  ...new Map(entries.map((entry) => [entry.id, entry])).values(),
]

/** Asks nothing where there is no query, and keeps what it found last. */
export function useConnectorDirectory(query: string | null): ConnectorDirectorySearch {
  const [found, setFound] = useState<FoundServices | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const rounds = useRef(0)

  useEffect(() => {
    if (query === null) return
    const asked = new AbortController()
    setFailed(false)
    searchDirectory({ query }, asked.signal).then(
      ({ entries, more, readAt }) => {
        if (asked.signal.aborted) return
        rounds.current += 1
        setFound({ round: rounds.current, query, entries, read: entries.length, more, readAt, paging: 'idle' })
      },
      () => !asked.signal.aborted && setFailed(true),
    )
    return () => asked.abort()
  }, [query, attempt])

  const loadMore = useCallback((): void => {
    if (!found?.more || found.paging === 'loading') return
    const amend = (change: (now: FoundServices) => Partial<FoundServices>): void =>
      setFound((now) => (now?.round === found.round ? { ...now, ...change(now) } : now))
    amend(() => ({ paging: 'loading' }))
    searchDirectory({ query: found.query, offset: found.read }).then(
      (page) =>
        amend((now) => ({
          entries: withoutRepeats([...now.entries, ...page.entries]),
          read: now.read + page.entries.length,
          more: page.more,
          paging: 'idle',
        })),
      () => amend(() => ({ paging: 'failed' })),
    )
  }, [found])

  const retry = useCallback((): void => setAttempt((count) => count + 1), [])

  return { found, failed, retry, loadMore }
}
