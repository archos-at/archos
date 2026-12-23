'use client'

import type { JSX } from 'react'
import { AlarmClock, Check, Undo2 } from 'lucide-react'
import { AttentionDot } from '@/components/ui/attention-dot'
import { Button } from '@/components/ui/button'
import { ROW_REVEAL } from '@/components/ui/row-hairline'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { movesFor, placeOfItem } from '@/lib/inbox/inbox-state'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import type { InboxMoves } from '../hooks/use-inbox-moves'
import { inboxDue } from '../lib/inbox-due'
import { leadOf } from '../lib/inbox-lead'
import { inboxReason } from '../lib/inbox-reason'
import { InboxDuePill } from './InboxDuePill'
import { InboxItemFace } from './InboxItemFace'
import { InboxLaterMenu } from './InboxLaterMenu'
import { InboxOutcome } from './InboxOutcome'

export type InboxEntryMoves = Pick<InboxMoves, 'finish' | 'postpone' | 'bringBack'>

export interface InboxEntryProps {
  item: InboxItemView
  current?: boolean
  onPick: (item: InboxItemView) => void
  moves?: InboxEntryMoves
  /** How many more of the same matter stand behind this one. */
  more?: number
  className?: string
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

export function EntryMoves({ item, moves, className }: { item: InboxItemView; moves: InboxEntryMoves; className?: string }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const possible = movesFor(item)
  const press = 'text-muted-foreground hover:text-foreground size-7'
  return (
    <span className={cn('flex items-center gap-0.5 rounded-control pointer-coarse:hidden', ROW_REVEAL, className)} data-testid="inbox-entry-moves">
      {possible.includes('postpone') && (
        <InboxLaterMenu onLater={(until) => moves.postpone(item, until)}>
          <Button variant="ghost" size="icon" className={press} aria-label={t('inbox.move.later')} title={t('inbox.move.later')} data-testid="inbox-entry-later" data-attr="inbox-entry-later">
            <AlarmClock aria-hidden />
          </Button>
        </InboxLaterMenu>
      )}
      {possible.includes('bring-back') && (
        <Button variant="ghost" size="icon" className={press} onClick={() => moves.bringBack(item)} aria-label={t('inbox.move.back')} title={t('inbox.move.back')} data-testid="inbox-entry-back" data-attr="inbox-entry-bring-back">
          <Undo2 aria-hidden />
        </Button>
      )}
      {possible.includes('finish') && (
        <Button variant="ghost" size="icon" className={press} onClick={() => moves.finish(item)} aria-label={t('inbox.move.done')} title={t('inbox.move.done')} data-testid="inbox-entry-done" data-attr="inbox-entry-done">
          <Check aria-hidden />
        </Button>
      )}
    </span>
  )
}

export function InboxEntry({ item, current = false, onPick, moves, more = 0, className }: InboxEntryProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const { title } = inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale)
  const { lead: shown, detail } = leadOf(item, title)
  const from = inboxReason(item, t) ?? detail
  const where = inboxEntryPlace(item, t('inbox.page.personal'), shown)
  const place = placeOfItem(item)
  const unread = !item.read && place !== 'done'
  const canMove = moves !== undefined && movesFor(item).length > 0
  return (
    <div
      className={cn(
        'group/row bg-background relative transition-colors duration-snap motion-reduce:transition-none',
        current ? 'bg-selected' : 'hover:bg-hover',
        className
      )}
    >
      <button
        type="button"
        onClick={() => onPick(item)}
        aria-current={current ? 'true' : undefined}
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
            <time
              className={cn('text-muted-foreground shrink-0 text-xs tabular-nums', canMove && 'pointer-fine:group-focus-within/row:opacity-0 pointer-fine:group-hover/row:opacity-0')}
              dateTime={item.updatedAt}
            >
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
      {canMove && <EntryMoves item={item} moves={moves} className="absolute right-3 top-2" />}
    </div>
  )
}
