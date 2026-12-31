'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import type { ArrivingUpload } from '@/adapters/api/upload-batches-client'
import { PhoneBarPlace } from '@/components/shell/phone-bar-actions'
import type { SectionPlace } from '@/components/shell/section-place'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { navCopy } from '@/i18n/namespaces/nav'
import type { InboxItemView } from '@/lib/inbox/types'
import { UploadPane, useArrivingUploads } from '@/features/uploads'
import { isMobileLayoutNow } from '@/hooks/use-is-mobile'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import { useInboxList } from '../hooks/use-inbox'
import { useInboxKeys } from '../hooks/use-inbox-keys'
import { finishesAtSource, useInboxMoves } from '../hooks/use-inbox-moves'
import { ISSUE_CLIENT, type InboxIssueClient } from '../hooks/use-inbox-issue'
import { MARK_CLIENT, type InboxMarkClient } from '../hooks/use-mark-answer'
import { useSteadyInbox } from '../hooks/use-steady-inbox'
import { useWaitingOn } from '../hooks/use-waiting-on'
import { nextAfterLeaving } from '../lib/inbox-entry-order'
import { waitingOf } from '../lib/inbox-desk'
import { headlineOf } from '../lib/inbox-headline'
import { newsByProject } from '../lib/inbox-matters'
import { outlastsDone } from '../lib/inbox-queue'
import { inboxShelfOf, SHELF_FILTER, type InboxShelf } from '../lib/inbox-tabs'
import { InboxDesk } from './InboxDesk'
import type { InboxEntryMoves } from './InboxEntry'
import { InboxOpened, isSettledByAnswer } from './InboxOpened'
import { InboxHeadlineSkeleton } from './InboxSkeleton'
import { InboxShelfList } from './InboxShelfList'
import { InboxSteps } from './InboxSteps'

/** Where list and opened entry do not fit side by side, the page starts with the list. */
const ONE_PANE_QUERY = '(width < 64rem)'

const NO_UPLOADS: readonly ArrivingUpload[] = []

/** The same entry comes back for the next occurrence, so what was answered is this one and not the entry. */
const occurrenceOf = (item: InboxItemView): string => `${item.id} ${item.updatedAt}`

export interface InboxWorkspaceProps {
  viewerId?: string | null
  offer?: ReactNode
  rules?: ReactNode
  markClient?: InboxMarkClient
  issueClient?: InboxIssueClient
}

export function InboxWorkspace({ viewerId = null, offer = null, rules = null, markClient = MARK_CLIENT, issueClient = ISSUE_CLIENT }: InboxWorkspaceProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const router = useRouter()
  const pathname = usePathname() ?? '/app/inbox'
  const params = useSearchParams()
  const shelf = inboxShelfOf(params?.get('tab'))
  const openId = params?.get('item') ?? null
  const onePane = useMediaQuery(ONE_PANE_QUERY)
  const tNav = useTranslations(navCopy)

  const waiting = useInboxList(shelf === null, 'requests')
  const shelved = useInboxList(shelf !== null, SHELF_FILTER[shelf ?? 'later'])
  const requests = shelf ? shelved : waiting
  const news = useInboxList(shelf === null, 'news')
  const waitingOn = useWaitingOn()
  const uploads = useArrivingUploads(shelf === null)
  const deskLoading = requests.loading || (!shelf && (news.loading || uploads === null))
  const deskRead = !deskLoading && !requests.error && (shelf !== null || !news.error)
  const steady = useSteadyInbox({ requests, news, arriving: uploads ?? NO_UPLOADS }, { ready: deskRead, onScreen: !(onePane && openId) })
  const arriving = steady.arriving
  const requestMoves = useInboxMoves(requests, markClient, issueClient)
  const newsMoves = useInboxMoves(news, markClient, issueClient)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())
  const [laterOpen, setLaterOpen] = useState(false)

  const open = useMemo(
    () => steady.requests.filter((item) => !requestMoves.leaving.has(item.id) && !(shelf !== 'done' && answered.has(occurrenceOf(item)))),
    [steady.requests, requestMoves.leaving, answered, shelf]
  )
  const happened = useMemo(() => steady.news.filter((item) => !newsMoves.leaving.has(item.id)), [steady.news, newsMoves.leaving])
  const waits = useMemo(() => waitingOf(shelf ? [] : open, happened), [shelf, open, happened])
  const { askers } = waits
  const toDo = useMemo(() => [...waits.pressing.map(({ matter }) => matter), ...waits.others.flatMap((asker) => asker.matters), ...waits.stale], [waits])
  const [staleChosen, setStaleChosen] = useState<boolean | null>(null)
  const staleOpen = staleChosen ?? (askers.length === 0 || waits.stale.some((matter) => matter.requests.some((item) => item.id === openId)))
  const changed = useMemo(() => (shelf ? [] : newsByProject(happened, toDo)), [shelf, happened, toDo])
  const entries = useMemo(
    () => (shelf ? open : [...toDo.filter((matter) => staleOpen || !waits.stale.includes(matter)).flatMap((matter) => matter.requests), ...changed.flatMap((block) => block.matters.map((matter) => matter.news[0]))]),
    [shelf, open, toDo, changed, staleOpen, waits.stale]
  )

  const named = [...open, ...happened].find((item) => item.id === openId) ?? null
  const upload = openId !== null && !named && arriving.some((one) => one.id === openId) ? openId : null
  const [openedByItself, setOpenedByItself] = useState<string | null>(null)
  const first = named || onePane || upload || requests.loading ? null : (entries.find((item) => item.id === openedByItself) ?? entries[0] ?? null)
  if ((first?.id ?? null) !== openedByItself) setOpenedByItself(first?.id ?? null)
  const picked = named ?? first

  /** Whether the opened entry is a page of its own in the history, so the browser's back leads to the list too. */
  const pageAdded = useRef(false)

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
      const opens = onePane && Boolean(next.item) && !openId
      if (next.item !== undefined) pageAdded.current = opens || (pageAdded.current && next.item !== null)
      router[next.shelf !== undefined || opens ? 'push' : 'replace'](search ? `${pathname}?${search}` : pathname, { scroll: false })
    },
    [params, pathname, router, onePane, openId]
  )

  const listOf = useCallback((item: InboxItemView) => (news.items.some((one) => one.id === item.id) ? { list: news, moves: newsMoves } : { list: requests, moves: requestMoves }), [news, newsMoves, requests, requestMoves])

  const pick = useCallback(
    (item: InboxItemView): void => {
      go({ item: item.id })
      if (!item.read) void listOf(item).list.markRead([item.id])
    },
    [go, listOf]
  )

  const pickUpload = useCallback((one: ArrivingUpload): void => go({ item: one.id }), [go])

  const backToList = useCallback((): void => {
    if (!pageAdded.current) return go({ item: null })
    pageAdded.current = false
    router.back()
  }, [go, router])

  const heading = useRef<HTMLHeadingElement>(null)
  const { show } = steady
  const showWaiting = useCallback((): void => {
    show()
    heading.current?.focus()
  }, [show])

  const root = useRef<HTMLDivElement>(null)
  const scrolledTo = useRef<string | null>(null)
  useEffect(() => {
    if (!named || scrolledTo.current === named.id) return
    scrolledTo.current = named.id
    root.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [named])

  const soughtUpdates = useRef(false)
  useEffect(() => {
    if (deskLoading || soughtUpdates.current) return
    soughtUpdates.current = true
    if (window.location.hash === '#inbox-changed') document.getElementById('inbox-changed')?.scrollIntoView()
  }, [deskLoading])

  const readingId = onePane ? (named?.id ?? upload) : null
  const lastRead = useRef<string | null>(null)
  useEffect(() => {
    const focus = (selector: string): void => root.current?.querySelector<HTMLElement>(selector)?.focus()
    if (readingId) focus(isMobileLayoutNow() ? '[data-testid="inbox-pane"]' : '[data-testid="inbox-pane-back"]')
    else {
      pageAdded.current = false
      if (lastRead.current) focus(`[data-item-id="${CSS.escape(lastRead.current)}"]`)
    }
    lastRead.current = readingId
  }, [readingId])

  const barPlace = useMemo<SectionPlace | null>(() => {
    if (!shelf && !readingId) return null
    const inbox = t('inbox.title')
    const list = shelf ? t(`inbox.shelf.${shelf}`) : inbox
    return readingId
      ? { title: list, trail: null, up: { label: tNav('backTo', { label: list }), onSelect: backToList } }
      : { title: list, trail: null, up: { label: tNav('backTo', { label: inbox }), onSelect: () => go({ shelf: null }) } }
  }, [shelf, readingId, t, tNav, backToList, go])

  const leave = useCallback(
    (item: InboxItemView): void => {
      if (picked?.id !== item.id) return
      const next = onePane ? null : nextAfterLeaving(entries, item.id)
      if (next) return pick(next)
      if (onePane) return backToList()
      go({ item: null })
    },
    [picked, entries, onePane, go, pick, backToList]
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
        by.finishAll(all, matter?.requests.some(outlastsDone) ? t('inbox.moved.staysOpen') : undefined)
        if (matter?.requests.length) void news.refresh()
      },
      postpone: (item, until) => aboutToLeave(item).postpone(item, until),
      bringBack: (item) => aboutToLeave(item).bringBack(item),
    }
  }, [leave, listOf, toDo, changed, news, t])

  const passedOn = useCallback(
    (item: InboxItemView): void => {
      leave(item)
      setAnswered((current) => new Set(current).add(occurrenceOf(item)))
      void requests.refresh()
    },
    [leave, requests]
  )

  const decided = useCallback(
    (items: readonly InboxItemView[]): void => {
      const settled = new Set(items.map((item) => item.id))
      const waitingStill = toDo.flatMap((matter) => matter.requests).filter((item) => item.id === picked?.id || !settled.has(item.id))
      const next = picked && settled.has(picked.id) ? nextAfterLeaving(waitingStill, picked.id) : null
      if (next) pick(next)
      else if (items[0]) leave(items[0])
      setAnswered((current) => new Set([...current, ...items.map(occurrenceOf)]))
      void requests.refresh()
    },
    [toDo, picked, pick, leave, requests]
  )

  const answer = useCallback((item: InboxItemView): void => (isSettledByAnswer(item) ? passedOn(item) : undefined), [passedOn])

  useInboxKeys({
    entries,
    picked,
    pick,
    ...moves,
    askLater: () => setLaterOpen(true),
    toggleRead: (item) => void (item.read ? listOf(item).list.markUnread([item.id]) : listOf(item).list.markRead([item.id])),
  })

  const matter = picked ? ([...toDo, ...changed.flatMap((block) => block.matters)].find((one) => one.requests.includes(picked) || one.news.includes(picked)) ?? null) : null
  const steps = matter ? (matter.requests.length > 0 ? matter.requests : matter.news) : []
  const opened = picked !== null || upload !== null
  const known = !requests.loading && !requests.error

  const headline = (): string => {
    if (shelf) return t(`inbox.shelf.${shelf}`)
    if (!known) return t('inbox.title')
    return headlineOf(askers, t)
  }

  const cameIn = [
    ...(['sending', 'reading'] as const).flatMap((stage) => {
      const count = arriving.filter((one) => one.sending === (stage === 'sending')).reduce((sum, one) => sum + one.expected, 0)
      return count > 0 ? [t(`inbox.arriving.${stage}`, { count })] : []
    }),
    ...(changed.length > 0 ? [t('inbox.news.count', { count: changed.reduce((sum, block) => sum + block.matters.length, 0) })] : []),
  ].join(', ')

  return (
    <div ref={root} className="grid h-full min-h-0 w-full lg:grid-cols-[27rem_minmax(0,1fr)]" data-after-placeholder={deskLoading || undefined} data-testid="inbox-workspace">
      {barPlace && <PhoneBarPlace place={barPlace} />}
      <div className={cn('min-h-0 min-w-0 overflow-y-auto px-5 pb-10 pt-6 md:px-8 md:pt-9', onePane && opened && 'hidden')} onPointerEnter={steady.onPointerEnter} onPointerLeave={steady.onPointerLeave} data-testid="inbox-list">
        <header className={cn('flex flex-col items-start', shelf ? 'gap-2 pb-8' : 'gap-1 pb-5')}>
          {shelf && (
            <Button variant="ghost" size="sm" className="arrives text-muted-foreground -ms-2.5 max-md:hidden" onClick={() => go({ shelf: null })} data-testid="inbox-shelf-back" data-attr="inbox-shelf-back">
              <ArrowLeft aria-hidden />
              {t('inbox.title')}
            </Button>
          )}
          <h1 key={shelf ?? 'desk'} ref={heading} tabIndex={-1} className={cn('w-full text-balance', PAGE_TITLE_CLASS, shelf && 'max-md:sr-only')} data-testid="inbox-standing">
            {!shelf && requests.loading ? (
              <>
                <span className="sr-only">{headline()}</span>
                <InboxHeadlineSkeleton />
              </>
            ) : (
              <span className="arrives">
                {headline()}
              </span>
            )}
          </h1>
          {/* Its line is always there, so what comes in never pushes the list. */}
          {!shelf && (
            <div className="flex h-6 w-full min-w-0 items-center gap-4 text-sm" data-testid="inbox-arrivals">
              {!deskLoading && askers.length > 0 && cameIn && (
                <a href="#inbox-changed" title={cameIn} className="arrives text-muted-foreground hover:text-foreground min-w-0 truncate underline-offset-4 hover:underline" data-testid="inbox-came-in">
                  <span className="block truncate [text-decoration:inherit]">{cameIn}</span>
                </a>
              )}
              <span role="status" className="contents">
                {steady.waiting > 0 && (
                  <Button variant="link" className="arrives h-6 shrink-0 p-0" onClick={showWaiting} data-testid="inbox-show-waiting" data-attr="inbox-show-waiting">
                    {t('inbox.showArrived', { count: steady.waiting })}
                  </Button>
                )}
              </span>
            </div>
          )}
        </header>
        {shelf ? (
          <InboxShelfList shelf={shelf} entries={open} list={requests} openId={picked?.id ?? null} onPick={pick} />
        ) : (
          <InboxDesk
            waiting={waits}
            staleOpen={staleOpen}
            onStaleOpenChange={setStaleChosen}
            onDismissed={decided}
            arriving={uploads && arriving}
            changed={changed}
            openId={picked?.id ?? upload}
            viewerId={viewerId}
            requests={requests}
            news={news}
            waitingOn={waitingOn}
            onPick={pick}
            onPickUpload={pickUpload}
            onSeenAll={() => newsMoves.finishAll(changed.flatMap((block) => happened.filter((item) => block.itemIds.includes(item.id))))}
          />
        )}
        {shelf === null && !deskLoading && !waitingOn.loading && (
          <footer className="arrives flex flex-col items-start gap-4 pt-10">
            <nav className="-ms-2.5 flex flex-wrap items-center" aria-label={t('inbox.shelf.label')}>
              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => go({ shelf: 'later' })} data-testid="inbox-shelf-later" data-attr="inbox-shelf-later">
                {t('inbox.shelf.later')}
                {requests.counts.later > 0 && (
                  <span className="tabular-nums">
                    {requests.counts.later}
                  </span>
                )}
              </Button>
              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => go({ shelf: 'done' })} data-testid="inbox-shelf-done" data-attr="inbox-shelf-done">
                {t('inbox.shelf.done')}
              </Button>
              {rules}
            </nav>
            {offer}
          </footer>
        )}
      </div>
      <div tabIndex={-1} className={cn('bg-sheet border-base min-h-0 min-w-0 overflow-y-auto lg:border-s', !opened && 'max-lg:hidden')} data-testid="inbox-pane">
        {onePane && opened && (
          <Button variant="ghost" className="text-muted-foreground m-2 max-md:hidden" onClick={backToList} data-testid="inbox-pane-back" data-attr="inbox-pane-back">
            <ArrowLeft aria-hidden />
            {t('inbox.title')}
          </Button>
        )}
        {upload ? (
          <div className="max-w-3xl px-5 py-6 md:px-10 md:py-8">
            <h2 className="pb-2 text-xl font-medium leading-snug">
              {arriving.filter((one) => one.id === upload).map((one) => t(one.sending ? 'inbox.arriving.sending' : 'inbox.arriving.reading', { count: one.expected }))}
            </h2>
            <UploadPane key={upload} batchId={upload} />
          </div>
        ) : picked ? (
          <InboxOpened
            key={picked.id}
            item={picked}
            viewerId={viewerId}
            markClient={markClient}
            issueClient={issueClient}
            moves={moves}
            steps={<InboxSteps items={steps} open={picked} onPick={pick} />}
            happened={matter && matter.requests.length > 0 ? matter.news.filter((item) => item.id !== picked.id) : []}
            onPick={pick}
            laterOpen={laterOpen}
            onLaterOpenChange={setLaterOpen}
            onAnswered={answer}
            onPassedOn={passedOn}
            same={picked.proposal && matter ? matter.requests.filter((item) => item.id !== picked.id) : []}
            onDecided={decided}
          />
        ) : (
          !shelf && known && !news.loading && <p className="arrives text-muted-foreground grid h-full place-items-center p-10 text-center">{t('inbox.page.nothingOpen')}</p>
        )}
      </div>
    </div>
  )
}
