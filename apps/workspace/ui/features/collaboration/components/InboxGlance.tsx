'use client'

import type { JSX } from 'react'
import { useRef, useState, type MouseEvent, type RefObject } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { LoadError } from '@/components/ui/load-error'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'
import { useInboxList } from '../hooks/use-inbox'
import { isOverdue } from '../lib/inbox-due'
import { waitingOf } from '../lib/inbox-desk'
import { headlineOf } from '../lib/inbox-headline'
import { isPlainClick } from '@/shared/utils/plain-click'
import { InboxEntry } from './InboxEntry'

export const INBOX_HREF = '/app/inbox'
const INBOX_NEWS_HREF = `${INBOX_HREF}#inbox-changed`
export const INBOX_GLANCE_LIMIT = 4

function Glance({ onLeave }: { onLeave: (href: string) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const list = useInboxList(true, 'requests')
  const { askers, pressing, others } = waitingOf(list.error ? [] : list.items, [])
  const waiting = [...pressing.map(({ matter }) => matter), ...others.flatMap((asker) => asker.matters)]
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
        <span className="text-foreground text-base font-semibold" data-testid="inbox-glance-head">
          {list.loading || list.error ? t('inbox.title') : headlineOf(askers, t)}
        </span>
        {late > 0 && <span className="arrives text-error text-sm font-medium">{t('inbox.bell.late', { count: late })}</span>}
      </p>
      {list.error ? (
        <div className="p-3">
          <LoadError title={t('inbox.errors.loadFailed')} onRetry={list.refresh} />
        </div>
      ) : list.loading ? null : waiting.length === 0 ? (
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

export interface InboxGlanceRow {
  ref: RefObject<HTMLLIElement | null>
  open: boolean
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void
}

export interface InboxGlanceProps {
  /** On the inbox's own page its row is a plain link: a glance at what is already on the screen says nothing. */
  here: boolean
  children: (row: InboxGlanceRow) => JSX.Element
}

export function InboxGlance({ here, children }: InboxGlanceProps): JSX.Element {
  const router = useRouter()
  const ref = useRef<HTMLLIElement>(null)
  const [asked, setAsked] = useState(false)
  const open = asked && !here

  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (here || !isPlainClick(event)) return
    event.preventDefault()
    setAsked(!open)
  }

  return (
    <Popover open={open} onOpenChange={setAsked}>
      <PopoverAnchor virtualRef={ref as RefObject<HTMLLIElement>} />
      {children({ ref, open, onClick })}
      <PopoverContent
        side="right"
        align="end"
        sideOffset={22}
        className="w-[25rem] overflow-hidden p-0"
        onInteractOutside={(event) => {
          if (ref.current?.contains(event.target as Node)) event.preventDefault()
        }}
      >
        {open && (
          <Glance
            onLeave={(href) => {
              setAsked(false)
              router.push(href)
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}
