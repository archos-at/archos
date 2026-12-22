'use client'

import { undoable } from '@/components/ui/undo-toast'
import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Archive, MailOpen, Inbox } from 'lucide-react'
import { toast } from 'sonner'
import { BackControl } from '@/components/shell/back-link'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView, InboxListFilter } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useInboxList } from '../hooks/use-inbox'
import { markOf } from '../hooks/use-inbox-mark'
import { MARK_CLIENT, type InboxMarkClient } from '../hooks/use-mark-answer'
import { useUndoableArchive } from '@/hooks/use-undoable-archive'
import { earliestDueFirst, nextAfterLeaving, sameDocumentAs } from '../lib/inbox-entry-order'
import { InboxEntry } from './InboxEntry'
import { InboxOpened, isSettledByAnswer } from './InboxOpened'
import { InboxQueueSkeleton } from './InboxSkeleton'

export const INBOX_TABS = ['waiting', 'news', 'archived'] as const
export type InboxTab = (typeof INBOX_TABS)[number]

const TAB_FILTER: Record<InboxTab, InboxListFilter> = { waiting: 'requests', news: 'news', archived: 'archived' }
const TAB_LABEL = { waiting: 'inbox.queue.waiting', news: 'inbox.queue.news', archived: 'inbox.filters.archived' } as const
const EMPTY = {
  waiting: ['inbox.empty.needsMeTitle', 'inbox.empty.needsMeDescription'],
  news: ['inbox.empty.allTitle', 'inbox.empty.allDescription'],
  archived: ['inbox.empty.archivedTitle', 'inbox.empty.archivedDescription'],
  waitingWithNews: ['inbox.empty.onlyNewsTitle', 'inbox.empty.onlyNewsDescription'],
} as const

/** Below this width an entry opens as its own page over the list; the `max-lg:` classes here say the same. */
const ONE_PANE_QUERY = '(width < 64rem)'

export function inboxTabOf(value: string | null | undefined): InboxTab {
  return INBOX_TABS.find((tab) => tab === value) ?? 'waiting'
}

export interface InboxWorkspaceProps {
  viewerId?: string | null
  offer?: ReactNode
  title?: string
  back?: ReactNode
  markClient?: InboxMarkClient
}

export function InboxWorkspace({ viewerId = null, offer = null, title, back = null, markClient = MARK_CLIENT }: InboxWorkspaceProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const router = useRouter()
  const pathname = usePathname() ?? '/app/inbox'
  const params = useSearchParams()
  const tab = inboxTabOf(params?.get('tab'))
  const pickedId = params?.get('item') ?? null
  const list = useInboxList(true, TAB_FILTER[tab])
  const archiveLater = useUndoableArchive(list.archive, { takeBack: list.unarchive })
  const resolving = useRef(new Map<string, InboxItemView>())
  const { refresh } = list
  const setMark = useCallback(
    async (itemId: string, status: 'open' | 'resolved', expectedStatus: 'open' | 'resolved'): Promise<boolean> => {
      const target = resolving.current.get(itemId)
      const mark = target ? markOf(target) : null
      if (!mark) return false
      const written = await markClient.update(mark.documentId, mark.annotationId, { status, expectedStatus }).then(
        () => true,
        () => false
      )
      if (!written) toast.error(t('inbox.mark.failed'))
      refresh()
      return written
    },
    [markClient, refresh, t]
  )
  const resolveLater = useUndoableArchive(
    useCallback((itemId: string) => setMark(itemId, 'resolved', 'open'), [setMark]),
    { takeBack: useCallback((itemId: string) => setMark(itemId, 'open', 'resolved'), [setMark]) }
  )
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())

  const entries = useMemo(() => {
    const hidden = (item: InboxItemView): boolean =>
      archiveLater.pendingIds.has(item.id) || resolveLater.pendingIds.has(item.id) || (tab === 'waiting' && answered.has(item.id))
    return earliestDueFirst(list.items.filter((item) => !hidden(item)))
  }, [list.items, archiveLater.pendingIds, resolveLater.pendingIds, answered, tab])

  const onePane = useMediaQuery(ONE_PANE_QUERY)
  const named = entries.find((item) => item.id === pickedId) ?? null
  const picked = named ?? (onePane ? null : (entries[0] ?? null))
  const sameDocument = useMemo(() => {
    const rest = picked ? sameDocumentAs(entries, picked) : []
    return rest.length > 0 ? { next: rest[0], remaining: rest.length } : null
  }, [entries, picked])

  const go = useCallback(
    (next: { tab?: InboxTab; item?: string | null }, how: 'push' | 'replace' = 'replace'): void => {
      const query = new URLSearchParams(params?.toString() ?? '')
      if (next.tab) {
        if (next.tab === 'waiting') query.delete('tab')
        else query.set('tab', next.tab)
        query.delete('item')
      }
      if (next.item !== undefined) {
        if (next.item) query.set('item', next.item)
        else query.delete('item')
      }
      const search = query.toString()
      router[how](search ? `${pathname}?${search}` : pathname, { scroll: false })
    },
    [params, pathname, router]
  )

  const pageAdded = useRef(false)
  const pick = useCallback(
    (item: InboxItemView): void => {
      const opensPage = onePane && named === null
      if (opensPage) pageAdded.current = true
      go({ item: item.id }, opensPage ? 'push' : 'replace')
      if (!item.read) void list.markRead([item.id])
    },
    [go, list, named, onePane]
  )

  const backToList = useCallback((): void => {
    if (pageAdded.current) router.back()
    else go({ item: null })
    pageAdded.current = false
  }, [go, router])

  const root = useRef<HTMLDivElement>(null)
  const lastRead = useRef<string | null>(null)
  const readingId = onePane ? (named?.id ?? null) : null
  useEffect(() => {
    const focus = (selector: string): void => root.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    if (readingId) focus('[data-testid="inbox-back-to-list"]')
    else {
      pageAdded.current = false
      if (lastRead.current) focus(`[data-item-id="${CSS.escape(lastRead.current)}"]`)
    }
    lastRead.current = readingId
  }, [readingId])

  const leave = useCallback(
    (itemId: string): void => {
      if (picked?.id !== itemId) return
      if (onePane) return backToList()
      const next = nextAfterLeaving(entries, itemId)
      if (next) pick(next)
      else go({ item: null })
    },
    [entries, picked, pick, go, onePane, backToList]
  )

  const archive = useCallback(
    (itemId: string): void => {
      leave(itemId)
      archiveLater.request(itemId)
      toast(t('inbox.archived'), undoable(t('inbox.undo'), () => archiveLater.undo(itemId)))
    },
    [archiveLater, leave, t]
  )

  const resolve = useCallback(
    (item: InboxItemView): void => {
      leave(item.id)
      resolving.current.set(item.id, item)
      resolveLater.request(item.id)
      toast(t('inbox.mark.resolved'), undoable(t('inbox.undo'), () => resolveLater.undo(item.id)))
    },
    [leave, resolveLater, t]
  )

  const answer = useCallback(
    (item: InboxItemView): void => {
      if (!isSettledByAnswer(item)) return
      leave(item.id)
      setAnswered((current) => new Set(current).add(item.id))
      refresh()
    },
    [leave, refresh]
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return
      const key = event.key.toLowerCase()
      const at = entries.findIndex((item) => item.id === picked?.id)
      if (key === 'j' || key === 'k') {
        const next = entries[at < 0 ? 0 : Math.min(entries.length - 1, Math.max(0, at + (key === 'j' ? 1 : -1)))]
        if (next) pick(next)
      } else if (!picked) return
      else if (key === 'enter' && picked.href && !target?.closest('button, a')) router.push(picked.href)
      else if (key === 'e' && !picked.archived) archive(picked.id)
      else if (key === 'r') document.querySelector<HTMLTextAreaElement>('[data-testid="inbox-opened-reply"]')?.focus()
      else if (key === 'u') void (picked.read ? list.markUnread([picked.id]) : list.markRead([picked.id]))
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [entries, pickedId, picked, pick, archive, list, router])

  const left = (counted: number, inTab: InboxTab, goes: (item: InboxItemView) => boolean): number =>
    tab === inTab ? Math.max(0, counted - list.items.filter((item) => goes(item) && !entries.includes(item)).length) : counted
  const waiting = left(list.counts.requests, 'waiting', () => true)
  const unread = left(list.counts.unread, 'news', (item) => !item.read)
  const tabSays: Record<InboxTab, string | null> = {
    waiting: waiting > 0 ? String(waiting) : null,
    news: unread > 0 ? t('inbox.queue.unread', { count: unread }) : null,
    archived: null,
  }
  const onlyNews = tab === 'waiting' && unread > 0
  const empty = EMPTY[onlyNews ? 'waitingWithNews' : tab]
  const hasAnything = entries.length > 0 || list.counts.requests + list.counts.news > 0
  const archiveAll = (): void => {
    go({ item: null })
    void list.archiveAll().then((archivedAt) => {
      if (!archivedAt) return
      toast(t('inbox.archivedAll'), undoable(t('inbox.undo'), () => void list.unarchiveAll(archivedAt)))
    })
  }

  return (
    <div ref={root} className="relative flex h-full min-h-0 flex-col" data-testid="inbox-workspace">
      <div className={cn('border-base flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b pb-4', named && 'max-lg:invisible')}>
        <div className="flex min-w-0 flex-col gap-1 max-md:sr-only">
          {back}
          {title && <h1 className={PAGE_TITLE_CLASS}>{title}</h1>}
        </div>
        <div className="flex min-h-8 min-w-0 flex-wrap items-center gap-2" data-testid="inbox-head-controls">
          <ToggleGroup type="single" segmented size="sm" value={tab} onValueChange={(value) => value && go({ tab: inboxTabOf(value) })} aria-label={t('inbox.filters.ariaLabel')}>
            {INBOX_TABS.map((key) => (
              <ToggleGroupItem key={key} value={key} data-testid={`inbox-tab-${key}`}>
                {t(TAB_LABEL[key])}
                {tabSays[key] && <span className="text-muted-foreground tabular-nums" data-testid={`inbox-tab-count-${key}`}>{tabSays[key]}</span>}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {tab === 'news' && unread > 0 && (
            <Button variant="ghost" size="sm" className="text-muted-foreground shrink-0" disabled={list.mutating} onClick={() => void list.markNewsRead()} data-testid="inbox-news-mark-read">
              <MailOpen aria-hidden />
              {t('inbox.markNewsRead')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className={cn('text-muted-foreground shrink-0', tab === 'archived' && 'invisible max-sm:hidden', !hasAnything && 'max-sm:hidden')}
            aria-hidden={tab === 'archived' || undefined}
            tabIndex={tab === 'archived' ? -1 : undefined}
            disabled={tab === 'archived' || !hasAnything || list.mutating}
            onClick={archiveAll}
            data-testid="inbox-archive-all"
          >
            <Archive aria-hidden />
            {t('inbox.archiveAll')}
          </Button>
        </div>
      </div>

      <div className={named ? 'max-lg:invisible' : 'contents'}>{offer}</div>

      {!list.loading && !list.error && entries.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center pb-16" data-testid="inbox-entries">
          <EmptyState
            icon={Inbox}
            title={t(empty[0])}
            description={t(empty[1], { count: unread })}
            action={
              onlyNews && (
                <Button size="sm" variant="secondary" onClick={() => go({ tab: 'news' })} data-testid="inbox-show-news">
                  {t('inbox.empty.showNews')}
                </Button>
              )
            }
            className="border-0 bg-transparent"
          />
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
          <div className={cn('scroll-fade-bottom min-h-0 min-w-0 overflow-y-auto pb-6', named && 'max-lg:invisible')} data-testid="inbox-entries">
            {list.loading ? (
              <InboxQueueSkeleton />
            ) : list.error ? (
              <EmptyState title={t('inbox.errors.loadFailed')} />
            ) : (
              <ul className="flex flex-col">
                {entries.map((item) => (
                  <li key={item.id}>
                    <InboxEntry item={item} current={item.id === picked?.id} onPick={pick} />
                  </li>
                ))}
                {list.hasMore && (
                  <li className="px-4 pt-3">
                    <Button variant="ghost" size="sm" disabled={list.loadingMore} onClick={list.loadMore}>
                      {list.loadingMore ? t('inbox.loadingMore') : t('inbox.loadMore')}
                    </Button>
                  </li>
                )}
              </ul>
            )}
          </div>

          <section
            className={cn('border-base flex min-h-0 min-w-0 flex-col gap-3 lg:border-l lg:p-6', named ? 'max-lg:bg-background max-lg:absolute max-lg:inset-0 max-lg:z-10' : 'max-lg:hidden')}
            aria-label={t('inbox.page.opened')}
            data-testid="inbox-opened"
          >
            <BackControl label={t('inbox.title')} onClick={backToList} className="-ml-1.5 shrink-0 lg:hidden" testId="inbox-back-to-list" data-attr="inbox-entry-back" />
            {picked && (
              <InboxOpened
                key={picked.id}
                item={picked}
                viewerId={viewerId}
                sameDocument={sameDocument}
                markClient={markClient}
                onArchive={archive}
                onUnarchive={(itemId) => void list.unarchive(itemId)}
                onResolve={resolve}
                onAnswered={answer}
                onPick={pick}
              />
            )}
          </section>
        </div>
      )}
    </div>
  )
}
