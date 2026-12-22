'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Kbd } from '@/components/ui/kbd'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useInboxList } from '../hooks/use-inbox'
import { useInboxKeys } from '../hooks/use-inbox-keys'
import { finishesAtSource, useInboxMoves } from '../hooks/use-inbox-moves'
import { MARK_CLIENT, type InboxMarkClient } from '../hooks/use-mark-answer'
import { useWaitingOn } from '../hooks/use-waiting-on'
import { isOverdue } from '../lib/inbox-due'
import { nextAfterLeaving } from '../lib/inbox-entry-order'
import { mattersToDo, newsByProject, type InboxMatter } from '../lib/inbox-matters'
import { inboxShelfOf, SHELF_FILTER, type InboxShelf } from '../lib/inbox-tabs'
import { InboxDesk } from './InboxDesk'
import type { InboxEntryMoves } from './InboxEntry'
import { InboxHead } from './InboxHead'
import { InboxMatterCard } from './InboxMatterCard'
import { isSettledByAnswer } from './InboxOpened'
import { InboxShelfList } from './InboxShelfList'

/** On a phone the first request stays shut, so the page starts with everything there is. */
const PHONE_QUERY = '(width < 48rem)'

/** In the address in place of an item: the reader shut the one that opens by itself. */
const NONE = 'none'

/** The same entry comes back for the next occurrence, so what was answered is this one and not the entry. */
const occurrenceOf = (item: InboxItemView): string => `${item.id} ${item.updatedAt}`

export interface InboxWorkspaceProps {
  viewerId?: string | null
  offer?: ReactNode
  rules?: ReactNode
  title?: string
  back?: ReactNode
  markClient?: InboxMarkClient
}

export function InboxWorkspace({ viewerId = null, offer = null, rules = null, title, back = null, markClient = MARK_CLIENT }: InboxWorkspaceProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const router = useRouter()
  const pathname = usePathname() ?? '/app/inbox'
  const params = useSearchParams()
  const shelf = inboxShelfOf(params?.get('tab'))
  const openId = params?.get('item') ?? null
  const phone = useMediaQuery(PHONE_QUERY)

  const requests = useInboxList(true, shelf ? SHELF_FILTER[shelf] : 'requests')
  const news = useInboxList(shelf === null, 'news')
  const waitingOn = useWaitingOn()
  const requestMoves = useInboxMoves(requests, markClient)
  const newsMoves = useInboxMoves(news, markClient)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())
  const [laterOpen, setLaterOpen] = useState(false)

  const open = useMemo(
    () => requests.items.filter((item) => !requestMoves.leaving.has(item.id) && !(shelf !== 'done' && answered.has(occurrenceOf(item)))),
    [requests.items, requestMoves.leaving, answered, shelf]
  )
  const happened = useMemo(() => news.items.filter((item) => !newsMoves.leaving.has(item.id)), [news.items, newsMoves.leaving])
  const toDo = useMemo(() => (shelf ? [] : mattersToDo(open, happened)), [shelf, open, happened])
  const changed = useMemo(() => (shelf ? [] : newsByProject(happened, toDo)), [shelf, happened, toDo])
  const entries = useMemo(
    () => (shelf ? open : [...toDo.flatMap((matter) => matter.requests), ...changed.flatMap((block) => block.matters.map((matter) => matter.news[0]))]),
    [shelf, open, toDo, changed]
  )

  const named = [...open, ...happened].find((item) => item.id === openId) ?? null
  const picked = named ?? (openId === NONE || phone || shelf ? null : (toDo[0]?.requests[0] ?? null))

  const go = useCallback(
    (next: { shelf?: InboxShelf | null; item?: string | null }): void => {
      const query = new URLSearchParams(params?.toString() ?? '')
      const set = (key: string, value: string | null | undefined): void => (value ? query.set(key, value) : query.delete(key))
      if (next.shelf !== undefined) {
        set('tab', next.shelf)
        query.delete('item')
      }
      if (next.item !== undefined) set('item', next.item)
      const search = query.toString()
      router[next.shelf === undefined ? 'replace' : 'push'](search ? `${pathname}?${search}` : pathname, { scroll: false })
    },
    [params, pathname, router]
  )

  const listOf = useCallback((item: InboxItemView) => (news.items.includes(item) ? { list: news, moves: newsMoves } : { list: requests, moves: requestMoves }), [news, newsMoves, requests, requestMoves])

  const pick = useCallback(
    (item: InboxItemView): void => {
      go({ item: item.id })
      if (!item.read) void listOf(item).list.markRead([item.id])
    },
    [go, listOf]
  )

  const root = useRef<HTMLDivElement>(null)
  const scrolledTo = useRef<string | null>(null)
  useEffect(() => {
    if (!named || scrolledTo.current === named.id) return
    scrolledTo.current = named.id
    root.current?.querySelector('[data-testid="inbox-matter-open"]')?.scrollIntoView({ block: 'nearest' })
  }, [named])

  const leave = useCallback(
    (item: InboxItemView): void => {
      if (picked?.id !== item.id) return
      const wasRequest = open.includes(item)
      const next = wasRequest && !shelf && !phone ? nextAfterLeaving(open, item.id) : null
      go({ item: next?.id ?? null })
    },
    [picked, open, shelf, phone, go]
  )

  const moves = useMemo<InboxEntryMoves>(() => {
    const aboutToLeave = (item: InboxItemView) => {
      leave(item)
      return listOf(item).moves
    }
    return {
      finish: (item) => {
        const matter = toDo.find((one) => one.requests.includes(item)) ?? changed.flatMap((block) => block.matters).find((one) => one.news.includes(item))
        const last = matter && matter.requests.length <= 1 && !finishesAtSource(item)
        const all = last ? [...matter.requests, ...matter.news] : []
        const by = aboutToLeave(item)
        if (all.length < 2) return by.finish(item)
        by.finishAll(all, matter?.requests.length ? t('inbox.moved.staysOpen') : undefined)
        if (matter?.requests.length) news.refresh()
      },
      postpone: (item, until) => aboutToLeave(item).postpone(item, until),
      bringBack: (item) => aboutToLeave(item).bringBack(item),
    }
  }, [leave, listOf, toDo, changed, news, t])

  const answer = useCallback(
    (item: InboxItemView): void => {
      if (!isSettledByAnswer(item)) return
      leave(item)
      setAnswered((current) => new Set(current).add(occurrenceOf(item)))
      requests.refresh()
    },
    [leave, requests]
  )

  useInboxKeys({
    entries,
    picked,
    pick,
    ...moves,
    askLater: () => setLaterOpen(true),
    toggleRead: (item) => void (item.read ? listOf(item).list.markUnread([item.id]) : listOf(item).list.markRead([item.id])),
  })

  const renderMatter = (matter: InboxMatter): JSX.Element => (
    <InboxMatterCard
      matter={matter}
      open={picked && (matter.requests.includes(picked) || matter.news.includes(picked)) ? picked : null}
      viewerId={viewerId}
      moves={moves}
      markClient={markClient}
      laterOpen={laterOpen}
      onLaterOpenChange={setLaterOpen}
      onPick={pick}
      onShut={() => go({ item: NONE })}
      onAnswered={answer}
    />
  )

  const standing =
    requests.loading || requests.error
      ? null
      : {
          needs: requests.hasMore ? Math.max(requests.counts.requests, toDo.length) : toDo.length,
          late: toDo.filter((matter) => matter.requests.some((item) => isOverdue(item))).length,
          waitingOn: waitingOn.waiting.length,
          projects: changed.length,
        }

  return (
    <div ref={root} className="h-full min-h-0 overflow-y-auto" data-testid="inbox-workspace">
      <div className="mx-auto flex w-full max-w-5xl flex-col pb-20">
        <InboxHead shelf={shelf} onShelf={(next) => go({ shelf: next })} title={title} back={back} rules={rules} standing={standing} later={requests.counts.later} />
        {shelf === null && offer}
        {shelf ? (
          <InboxShelfList shelf={shelf} entries={open} list={requests} renderMatter={renderMatter} />
        ) : (
          <InboxDesk
            toDo={toDo}
            changed={changed}
            openItem={picked}
            requests={requests}
            news={news}
            waitingOn={waitingOn}
            onFinishBlock={(block) => newsMoves.finishAll(happened.filter((item) => block.itemIds.includes(item.id)))}
            renderMatter={renderMatter}
          />
        )}
        <p className="text-muted-foreground flex items-center gap-1.5 pt-12 text-xs max-lg:hidden pointer-coarse:hidden" data-testid="inbox-keys">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
          {t('inbox.keys.move')}
          <Kbd className="ms-2">E</Kbd>
          {t('inbox.keys.done')}
          <Kbd className="ms-2">H</Kbd>
          {t('inbox.keys.later')}
        </p>
      </div>
    </div>
  )
}
