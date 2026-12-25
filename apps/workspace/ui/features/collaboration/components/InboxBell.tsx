'use client'

import type { JSX } from 'react'
import { useState, type MouseEvent } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowRight, Bell } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import { useInboxBadge, useInboxList } from '../hooks/use-inbox'
import { isOverdue } from '../lib/inbox-due'
import { askersOf } from '../lib/inbox-askers'
import { headlineOf } from '../lib/inbox-headline'
import { isPlainClick } from '@/shared/utils/plain-click'
import { InboxBadge } from './InboxBadge'
import { InboxEntry } from './InboxEntry'
import { InboxNewsDot } from './InboxNewsDot'

export const INBOX_HREF = '/app/inbox'
const INBOX_NEWS_HREF = `${INBOX_HREF}#inbox-changed`
export const INBOX_GLANCE_LIMIT = 4

function Glance({ onLeave }: { onLeave: (href: string) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const list = useInboxList(true, 'requests')
  const askers = askersOf(list.error ? [] : list.items, [])
  const waiting = askers.flatMap((asker) => asker.matters)
  const late = waiting.filter((matter) => matter.requests.some((item) => isOverdue(item))).length
  const open = (item: InboxItemView): void => onLeave(`${INBOX_HREF}?item=${encodeURIComponent(item.id)}`)
  const follow = (event: MouseEvent<HTMLAnchorElement>, href: string): void => {
    if (!isPlainClick(event)) return
    event.preventDefault()
    onLeave(href)
  }
  return (
    <div className="flex flex-col" data-testid="inbox-glance">
      <p className="border-base flex items-baseline gap-2 border-b px-4 py-3">
        <span className="text-foreground text-base font-semibold" data-testid="inbox-glance-head">{list.loading || list.error ? t('inbox.title') : headlineOf(askers, t)}</span>
        {late > 0 && <span className="text-error text-sm font-medium">{t('inbox.bell.late', { count: late })}</span>}
      </p>
      {list.error ? (
        <p className="text-muted-foreground px-4 py-4 text-sm">{t('inbox.errors.loadFailed')}</p>
      ) : waiting.length === 0 && !list.loading ? (
        <p className="text-muted-foreground px-4 py-4 text-sm">{t('inbox.askers.nobody')}</p>
      ) : (
        <ul className="divide-base flex flex-col divide-y">
          {waiting.slice(0, INBOX_GLANCE_LIMIT).map(({ key, requests: [item, ...rest] }) => (
            <li key={key}>
              <InboxEntry item={item} more={rest.length} onPick={open} />
            </li>
          ))}
        </ul>
      )}
      <div className="border-base flex items-center justify-between gap-2 border-t px-4 py-3">
        {list.counts.unread > 0 && (
          <Link href={INBOX_NEWS_HREF} onClick={(event) => follow(event, INBOX_NEWS_HREF)} className="text-foreground text-sm hover:underline" data-testid="inbox-glance-news">
            {t('inbox.bell.news', { count: list.counts.unread })}
          </Link>
        )}
        <Link href={INBOX_HREF} onClick={(event) => follow(event, INBOX_HREF)} className="text-foreground ms-auto inline-flex items-center gap-1.5 text-sm font-medium hover:underline" data-testid="inbox-glance-open">
          {t('inbox.bell.open')}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </div>
  )
}

export interface InboxBellProps {
  compact?: boolean
  tourAnchor?: string
  pathname?: string
  className?: string
}

export function InboxBell({ compact = false, tourAnchor, pathname: pathnameOverride, className }: InboxBellProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const router = useRouter()
  const routerPathname = usePathname()
  const pathname = pathnameOverride ?? routerPathname ?? ''
  const here = pathname === INBOX_HREF || pathname.startsWith(`${INBOX_HREF}/`)
  const { pending, unread } = useInboxBadge(true)
  const name = [
    pending > 0 ? t('inbox.badgeAria', { count: pending }) : t('inbox.navLabel'),
    ...(unread > 0 ? [t('inbox.bell.news', { count: unread })] : []),
  ].join(', ')
  const [open, setOpen] = useState(false)

  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!isPlainClick(event)) return
    event.preventDefault()
    if (here) {
      if (window.history.length > 1) router.back()
      else router.push('/app')
      return
    }
    setOpen((was) => !was)
  }

  return (
    <Popover open={open && !here} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Link
          href={INBOX_HREF}
          onClick={onClick}
          aria-label={here ? t('inbox.bell.back') : name}
          aria-current={here ? 'page' : undefined}
          aria-expanded={here ? undefined : open}
          title={here ? t('inbox.bell.back') : t('inbox.navLabel')}
          data-testid="inbox-bell"
          data-tour={tourAnchor}
          className={cn(
            'border-base text-foreground flex shrink-0 items-center justify-center gap-1.5 rounded-control border transition-colors duration-quick ease-out motion-reduce:transition-none',
            compact ? 'size-8 flex-col gap-0 border-transparent pointer-coarse:size-11' : 'h-8 min-w-8 px-2 pointer-coarse:h-11',
            'hover:bg-desk in-data-[sidebar=sidebar]:hover:bg-selected focus-visible:ring-2 focus-visible:ring-ring/50',
            (here || open) && 'bg-sheet hover:bg-sheet in-data-[sidebar=sidebar]:hover:bg-sheet',
            className
          )}
        >
          <span className="relative shrink-0">
            <Bell className="size-4" aria-hidden />
            <InboxNewsDot unread={unread} className="absolute -top-0.5 -right-0.5 size-2" />
          </span>
          <InboxBadge pending={pending} />
        </Link>
      </PopoverAnchor>
      <PopoverContent side={compact ? 'right' : 'top'} align="end" sideOffset={14} className="w-[25rem] overflow-hidden p-0">
        {open && !here && (
          <Glance
            onLeave={(href) => {
              setOpen(false)
              router.push(href)
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}
