'use client'

import type { JSX } from 'react'
import { AttentionDot } from '@/components/ui/attention-dot'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import { EntryMoves, type InboxEntryMoves } from './InboxEntry'

/** News is told, not asked: what happened first, a word of it after. The project stands over it already. */
export function InboxNewsRow({ item, more, onPick, moves }: { item: InboxItemView; more: number; onPick: (item: InboxItemView) => void; moves?: InboxEntryMoves }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const { title, body } = inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale)
  const under = [item.excerpt ?? body, more > 0 && t('inbox.entryMore', { count: more })].filter(Boolean).join(' · ')
  return (
    <div className="group/row hover:bg-hover relative flex items-start gap-3 rounded-control px-2 py-2 transition-colors duration-snap motion-reduce:transition-none">
      <span className="flex h-5 w-2 shrink-0 items-center" aria-hidden>
        <AttentionDot show={!item.read} className="size-1.5 ring-0" />
      </span>
      <button
        type="button"
        onClick={() => onPick(item)}
        data-item-id={item.id}
        data-testid="inbox-entry"
        className="flex min-w-0 flex-1 flex-col text-left outline-none after:absolute after:inset-0 after:rounded-control focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
      >
        <span className="text-foreground text-pretty text-sm leading-5" data-testid="inbox-entry-title">
          {title}
        </span>
        {under && <span className="text-muted-foreground line-clamp-1 text-xs leading-5">{under}</span>}
      </button>
      <time className={cn('text-muted-foreground shrink-0 text-xs leading-5 tabular-nums', moves && 'pointer-fine:group-focus-within/row:opacity-0 pointer-fine:group-hover/row:opacity-0')} dateTime={item.updatedAt}>
        {formatRelativeTime(item.updatedAt, locale, undefined, 'short')}
      </time>
      {moves && <EntryMoves item={item} moves={moves} className="absolute right-2 top-1.5 z-[1]" />}
    </div>
  )
}
