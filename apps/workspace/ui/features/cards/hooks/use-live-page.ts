'use client'

import { useCallback, useEffect, useState } from 'react'
import { addressOfRow, shelfOfRow, toFileItem, type FileItem } from '@/features/documents/chat-card-parts'
import { onDocumentsChanged } from '@/lib/documents/document-changes'
import { fetchDocumentRow, type LocatedDocumentRow } from '@/lib/documents/level-client'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import { namesOnTheWay } from '../lib/page-place'

export interface PageHere {
  state: 'here'
  file: FileItem
  href: string
  shelf: CopyTarget['scope']
  names: readonly string[]
}

export type LivePage = { state: 'reading' | 'gone' | 'unread' } | PageHere

type Arrival = (row: LocatedDocumentRow | null) => Promise<void>

const cardsOf = new Map<string, Set<Arrival>>()

function tellCardsOf(documentId: string, row: LocatedDocumentRow | null): void {
  for (const arrive of [...(cardsOf.get(documentId) ?? [])]) void arrive(row)
}

export function useLivePage(documentId: string, seen: boolean): { page: LivePage; retry: () => void } {
  const [page, setPage] = useState<LivePage>({ state: 'reading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    if (!seen) return
    let leaving = new AbortController()
    let naming = new AbortController()

    const arrive = async (row: LocatedDocumentRow | null): Promise<void> => {
      naming.abort()
      if (!row) return setPage({ state: 'gone' })
      const { signal } = (naming = new AbortController())
      const shelf = shelfOfRow(row)
      const here = { state: 'here' as const, file: toFileItem(row), href: addressOfRow(row), shelf: shelf.scope }
      setPage((before) => ({ ...here, names: before.state === 'here' && before.href === here.href ? before.names : [] }))
      const names = await namesOnTheWay(row, shelf)
      if (!signal.aborted) setPage({ ...here, names })
    }
    const read = (): void => {
      leaving.abort()
      const { signal } = (leaving = new AbortController())
      fetchDocumentRow(documentId, { signal }).then(
        (row) => {
          if (!signal.aborted) tellCardsOf(documentId, row)
        },
        () => {
          if (!signal.aborted) setPage((before) => (before.state === 'here' ? before : { state: 'unread' }))
        }
      )
    }

    const cards = cardsOf.get(documentId) ?? new Set()
    cardsOf.set(documentId, cards.add(arrive))
    const stop = onDocumentsChanged(read)
    read()
    return () => {
      stop()
      cards.delete(arrive)
      if (cards.size === 0) cardsOf.delete(documentId)
      leaving.abort()
      naming.abort()
    }
  }, [documentId, seen, tries])

  const retry = useCallback(() => {
    setPage({ state: 'reading' })
    setTries((before) => before + 1)
  }, [])
  return { page, retry }
}
