'use client'

import { useEffect, useId, useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { Cable, Check, Link2, SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { LoadError } from '@/components/ui/load-error'
import { LoadMore } from '@/components/ui/load-more'
import { SearchField } from '@/components/ui/search-field'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import type { ConnectorView, DirectoryEntry } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import type { FoundServices } from '../hooks/use-connector-directory'
import type { StoreSearch } from '../hooks/use-store-search'
import { arrowTarget, isArrowKey } from '../lib/arrow-target'

const RANKING_URL = 'https://majestic.com/reports/majestic-million'
const RANKING_LICENCE_URL = 'https://creativecommons.org/licenses/by/3.0/'

const COLUMNS = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'

const CARD = cn(
  'bg-card hover:bg-sheet-hover flex w-full min-w-0 gap-3 rounded-surface border p-4 text-left transition-colors duration-quick ease-out motion-reduce:transition-none',
  FOCUS_RING,
)

export const OWN_BUTTON = '[data-testid="connector-store-own"]'
/** Not the id of a service, which has a slash in it. */
export const ADDRESS_CARD = 'address'
export const cardOf = (id: string): string => `[data-directory-entry="${CSS.escape(id)}"]`

const cardsIn = (results: HTMLElement | null): HTMLElement[] => [...(results?.querySelectorAll<HTMLElement>('[data-directory-entry]') ?? [])]

const goTo = (card: HTMLElement | undefined): void => {
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'nearest' })
}

export interface ConnectorStoreProps {
  search: StoreSearch
  forOffice: boolean
  connectors: readonly ConnectorView[]
  onPick: (entry: DirectoryEntry) => void
  onOpenConnector: (id: string) => void
  onAddByHand: () => void
  onAddAddress: (address: string) => void
}

export function ConnectorStore({ search, forOffice, connectors, onPick, onOpenConnector, onAddByHand, onAddAddress }: ConnectorStoreProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const { failed, retry, loadMore, address, searching, scrolledTo } = search
  const found = address && (searching || failed || !search.found?.entries.length) ? null : search.found
  const field = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)

  const fromField = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && address && !event.nativeEvent.isComposing) {
      event.preventDefault()
      return onAddAddress(address)
    }
    const [first] = cardsIn(results.current)
    if (event.key !== 'ArrowDown' || !first) return
    event.preventDefault()
    goTo(first)
  }

  const betweenCards = (event: KeyboardEvent): void => {
    if (!isArrowKey(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const all = cardsIn(results.current)
    const here = all.find((card) => card === event.target)
    if (!here) return
    const next = arrowTarget(
      here.getBoundingClientRect(),
      all.map((card) => card.getBoundingClientRect()),
      event.key,
    )
    if (next === null && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (next === null) field.current?.focus()
    else goTo(all[next])
  }

  const round = found?.round
  const count = found?.entries.length ?? 0
  const shownBefore = useRef({ round, count })
  useEffect(() => {
    if (results.current) results.current.scrollTop = scrolledTo.current
  }, [scrolledTo])
  useEffect(() => {
    const before = shownBefore.current
    shownBefore.current = { round, count }
    if (before.round !== round) {
      if (results.current) results.current.scrollTop = 0
      return
    }
    if (count <= before.count || results.current?.contains(document.activeElement)) return
    if (document.activeElement === field.current) return
    goTo(cardsIn(results.current)[before.count + (address ? 1 : 0)])
  }, [round, count, address])

  const byHand = (
    <Button variant="secondary" onClick={onAddByHand} data-testid="connector-store-by-hand" data-attr="connector-store-by-hand">
      {t('store.enterAddress')}
    </Button>
  )

  const shown = (): ReactNode => {
    if (failed && !address) return <LoadError title={t('store.loadError')} onRetry={retry} />
    if (!found && !address) return <LoadingCards label={t('store.loading')} />
    if (found?.entries.length === 0) {
      return (
        <EmptyState
          variant="bare"
          className="min-h-full"
          icon={found.readAt ? SearchX : Cable}
          {...emptyText(found, t)}
          action={byHand}
          data-testid={found.readAt ? 'connector-store-none' : 'connector-store-unread'}
        />
      )
    }
    return (
      <>
        <ul className={cn('animate-arrive', COLUMNS)} onKeyDown={betweenCards}>
          {address && (
            <li className="col-span-full flex min-w-0">
              <AddressCard address={address} onChoose={() => onAddAddress(address)} />
            </li>
          )}
          {found?.entries.map((entry) => {
            const there = connectors.find(({ id, url }) => id === entry.connectorId || url === entry.url)
            return (
              <li key={entry.id} className="flex min-w-0">
                <DirectoryCard entry={entry} added={there !== undefined} onChoose={() => (there ? onOpenConnector(there.id) : onPick(entry))} />
              </li>
            )
          })}
        </ul>
        {found && (
          <LoadMore
            auto={false}
            hasMore={found.more}
            loading={found.paging === 'loading'}
            failed={found.paging === 'failed'}
            onLoadMore={loadMore}
            loadMoreLabel={t('store.more')}
            loadingLabel={t('store.loadingMore')}
            failedLabel={t('store.moreFailed')}
          />
        )}
      </>
    )
  }

  return (
    <>
      <DialogHeader className="arrives shrink-0 pr-10">
        <DialogTitle>{t('store.title')}</DialogTitle>
        <DialogDescription>{t(forOffice ? 'store.descriptionOffice' : 'store.description')}</DialogDescription>
      </DialogHeader>
      <SearchField
        className="arrives shrink-0"
        value={search.text}
        onChange={search.type}
        placeholder={t('store.searchHint')}
        label={t('store.search')}
        clearLabel={t('searchClear')}
        inputRef={field}
        onKeyDown={fromField}
      />
      <p role="status" className="sr-only" data-testid="connector-store-count">
        {[address && `${t('store.addAddress')}: ${address}`, found && !searching && !failed && countText(found, t)].filter(Boolean).join('. ')}
      </p>
      <div
        ref={results}
        aria-busy={searching || undefined}
        onScroll={(event) => {
          scrolledTo.current = event.currentTarget.scrollTop
        }}
        className="arrives -mx-6 min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] px-6 py-1 phone:-mx-4 phone:px-4"
      >
        <div className={cn('min-h-full transition-opacity duration-base ease-out motion-reduce:transition-none', searching && found && 'opacity-60 delay-150')}>
          {shown()}
        </div>
      </div>
      <div className="arrives flex shrink-0 flex-col gap-2">
        {!failed && found && found.entries.length > 0 && <Source />}
        <p className="text-muted-foreground text-sm">
          {t('store.notListed')}{' '}
          <Button variant="inline" onClick={onAddByHand} data-testid="connector-store-own" data-attr="connector-store-own">
            {t('addByAddress')}
          </Button>
        </p>
      </div>
    </>
  )
}

type Translate = (key: string, vars?: Record<string, string | number>) => string

function countText(found: FoundServices, t: Translate): string {
  const { query, entries } = found
  if (entries.length === 0) return emptyText(found, t).title
  return t(query ? 'store.countFor' : 'store.count', { count: entries.length, query })
}

function emptyText({ query, readAt }: FoundServices, t: Translate): { title: string; description: string } {
  if (!readAt) return { title: t('store.unread.title'), description: t('store.unread.description') }
  return { title: t(query ? 'store.none.titleFor' : 'store.none.title', { query }), description: t('store.none.description') }
}

function DirectoryCard({ entry, added, onChoose }: { entry: DirectoryEntry; added: boolean; onChoose: () => void }): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const id = useId()
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-labelledby={cn(`${id}-title ${id}-domain`, added && `${id}-added`)}
      aria-describedby={`${id}-description`}
      data-directory-entry={entry.id}
      data-testid="directory-entry"
      data-attr="directory-entry"
      className={cn(CARD, 'flex-col')}
    >
      <span className="flex w-full min-w-0 items-start gap-3">
        <ConnectorIcon name={entry.title} src={entry.icon} size={40} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center justify-between gap-2">
            <span id={`${id}-title`} className="truncate text-sm font-medium">
              {entry.title}
            </span>
            {added && (
              <span id={`${id}-added`} className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-xs">
                <Check className="size-3.5" aria-hidden />
                {t('store.added')}
              </span>
            )}
          </span>
          <span id={`${id}-domain`} className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
            {entry.domain}
          </span>
        </span>
      </span>
      <span id={`${id}-description`} className="text-muted-foreground line-clamp-2 text-sm [overflow-wrap:anywhere]">
        {entry.description}
      </span>
    </button>
  )
}

function AddressCard({ address, onChoose }: { address: string; onChoose: () => void }): JSX.Element {
  const t = useTranslations(connectorsCopy)
  return (
    <button
      type="button"
      onClick={onChoose}
      data-directory-entry={ADDRESS_CARD}
      data-testid="connector-store-address"
      data-attr="connector-store-address"
      className={cn(CARD, 'items-center')}
    >
      <span className="bg-sheet text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-control shadow-sm" aria-hidden>
        <Link2 className="size-5" />
      </span>
      <span className="flex min-w-0 flex-col text-sm">
        <span className="font-medium">{t('store.addAddress')}</span>
        <span className="text-muted-foreground [overflow-wrap:anywhere]">{address}</span>
      </span>
    </button>
  )
}

function LoadingCards({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-label={label} className={COLUMNS}>
      {Array.from({ length: 9 }, (_, index) => (
        <Skeleton key={index} className={cn('h-32 rounded-surface', index > 4 && 'max-sm:hidden')} />
      ))}
    </div>
  )
}

function Source(): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const link = (href: string, text: string): JSX.Element => (
    <a href={href} target="_blank" rel="noreferrer" className="hover:text-foreground underline underline-offset-2">
      {text}
    </a>
  )
  return (
    <p className="text-muted-foreground shrink-0 text-pretty text-xs" data-testid="connector-store-source">
      {t('store.source')} {t('store.order')} {link(RANKING_URL, t('store.ranking'))} ({link(RANKING_LICENCE_URL, t('store.rankingLicence'))}).
    </p>
  )
}
