'use client'

import type { JSX } from 'react'
import { AttentionDot } from '@/components/ui/attention-dot'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { placeOfItem } from '@/lib/inbox/inbox-state'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import type { InboxMoves } from '../hooks/use-inbox-moves'
import { inboxDue } from '../lib/inbox-due'
import { leadOf } from '../lib/inbox-lead'
import { inboxReason } from '../lib/inbox-reason'
import { InboxDuePill } from './InboxDuePill'
import { InboxItemFace } from './InboxItemFace'
import { InboxOutcome } from './InboxOutcome'

export type InboxEntryMoves = Pick<InboxMoves, 'finish' | 'postpone' | 'bringBack'>

export interface InboxEntryProps {
  item: InboxItemView
  onPick: (item: InboxItemView) => void
  /** How many more of the same matter stand behind this one. */
  more?: number
}

export function InboxDueBadge({ item }: { item: InboxItemView }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const due = inboxDue(item, t, locale)
  if (!due) return null
  return <InboxDuePill due={due} testId="inbox-entry-due" />
}

export function inboxEntryPlace(item: InboxItemView, personal: string, shown: string): string {
  const subject = item.subject && item.subject !== item.projectName && !shown.includes(item.subject) ? item.subject : null
  return [item.projectName ?? personal, subject].filter(Boolean).join(' · ')
}

export function InboxEntry({ item, onPick, more = 0 }: InboxEntryProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const { title } = inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale)
  const { lead: shown, detail } = leadOf(item, title)
  const from = inboxReason(item, t) ?? detail
  const where = inboxEntryPlace(item, t('inbox.page.personal'), shown)
  const place = placeOfItem(item)
  const unread = !item.read && place !== 'done'
  return (
    <div className="bg-background hover:bg-hover relative transition-colors duration-snap motion-reduce:transition-none">
      <button
        type="button"
        onClick={() => onPick(item)}
        data-item-id={item.id}
        data-testid="inbox-entry"
        data-focus-inset=""
        className="focus-visible:ring-ring/50 relative flex w-full min-w-0 items-start gap-3 py-3 pl-6 pr-4 text-left focus-visible:ring-2"
      >
        <AttentionDot show={unread} className="absolute left-2 top-6 size-1.5 ring-0" />
        <span className="shrink-0" aria-hidden>
          <InboxItemFace item={item} size="sm" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-3">
            <span className={cn('text-foreground line-clamp-2 min-w-0 flex-1 text-sm leading-snug', unread && 'font-medium')} data-testid="inbox-entry-title">
              {shown}
            </span>
            <time className="text-muted-foreground shrink-0 text-xs tabular-nums" dateTime={item.updatedAt}>
              {formatRelativeTime(item.updatedAt, locale, undefined, 'short')}
            </time>
          </span>
          {from && (
            <span className="text-muted-foreground truncate text-xs" data-testid="inbox-entry-from">
              {from}
            </span>
          )}
          <span className="text-muted-foreground flex min-w-0 items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate" data-testid="inbox-entry-project">
              {where}
            </span>
            {more > 0 && (
              <span className="text-foreground shrink-0 font-medium" data-testid="inbox-entry-more">
                {t('inbox.entryMore', { count: more })}
              </span>
            )}
            {place !== 'later' && <InboxDueBadge item={item} />}
            <InboxOutcome item={item} />
          </span>
        </span>
      </button>
    </div>
  )
}
