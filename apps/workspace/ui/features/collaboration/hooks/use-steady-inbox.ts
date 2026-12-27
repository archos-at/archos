'use client'

import { useCallback, useMemo, useState, type PointerEvent } from 'react'
import type { ArrivingUpload } from '@/adapters/api/upload-batches-client'
import { useMediaQuery } from '@/hooks/use-media-query'
import type { InboxItemView } from '@/lib/inbox/types'
import type { UseInboxListResult } from './use-inbox'

type Listed = Pick<UseInboxListResult, 'items' | 'hasMore'>

export interface InboxLists {
  requests: Listed
  news: Listed
  arriving: readonly ArrivingUpload[]
}

export interface SteadyInbox {
  requests: readonly InboxItemView[]
  news: readonly InboxItemView[]
  arriving: readonly ArrivingUpload[]
  waiting: number
  show: () => void
  onPointerEnter: (event: PointerEvent) => void
  onPointerLeave: (event: PointerEvent) => void
}

const NO_HOVER_QUERY = '(hover: none)'

/** What was listed stays as it stood, and what came in since waits. Only an older page, which follows all of it, joins at once. */
function asItStood(items: readonly InboxItemView[], stood: Listed): { items: InboxItemView[]; waiting: number } {
  const before = new Map(stood.items.map((item) => [item.id, item]))
  const lastStood = items.findLastIndex((item) => before.has(item.id))
  let waiting = 0
  const shown = items.flatMap((item, index) => {
    const was = before.get(item.id)
    if (!was && stood.hasMore && index > lastStood) return [item]
    if (was?.updatedAt === item.updatedAt) return [item]
    waiting += 1
    return was ? [{ ...was, read: item.read, state: item.state }] : []
  })
  return { items: shown, waiting }
}

/** Under a pointer the inbox keeps its rows where they are. A finger points without being seen to, so on a touch screen
    what comes in waits for as long as the list is on the screen. */
export function useSteadyInbox(lists: InboxLists, { ready, onScreen }: { ready: boolean; onScreen: boolean }): SteadyInbox {
  const noHover = useMediaQuery(NO_HOVER_QUERY)
  const [inside, setInside] = useState(false)
  const [stood, setStood] = useState<InboxLists | null>(null)

  const keeps = ready && onScreen && (noHover || inside)
  if (keeps && !stood) setStood(lists)
  if (!keeps && stood) setStood(null)

  const onPointerEnter = useCallback((event: PointerEvent): void => setInside(event.pointerType !== 'touch'), [])
  const onPointerLeave = useCallback((): void => setInside(false), [])
  const show = useCallback((): void => setStood(null), [])

  const requests = useMemo(() => (stood ? asItStood(lists.requests.items, stood.requests) : null), [lists.requests.items, stood])
  const news = useMemo(() => (stood ? asItStood(lists.news.items, stood.news) : null), [lists.news.items, stood])

  const handlers = { show, onPointerEnter, onPointerLeave }
  if (!stood || !requests || !news) return { requests: lists.requests.items, news: lists.news.items, arriving: lists.arriving, waiting: 0, ...handlers }

  const now = new Map(lists.arriving.map((upload) => [upload.id, upload]))
  const arriving = stood.arriving.flatMap((upload) => now.get(upload.id) ?? (inside ? upload : []))
  const uploadsWaiting = lists.arriving.filter((upload) => !stood.arriving.some((one) => one.id === upload.id)).length
  return { requests: requests.items, news: news.items, arriving, waiting: requests.waiting + news.waiting + uploadsWaiting, ...handlers }
}
