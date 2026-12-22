'use client'

import type { JSX } from 'react'
import { AttentionDot } from '@/components/ui/attention-dot'
import { Button } from '@/components/ui/button'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import { leadOf, verbOf } from '../lib/inbox-lead'
import { inboxReason } from '../lib/inbox-reason'
import { EntryMoves, InboxDueBadge, inboxEntryPlace, type InboxEntryMoves } from './InboxEntry'
import { InboxItemFace } from './InboxItemFace'

/** A request, shut: who asks for what, and the word for what it takes. */
export function InboxRequestCard({ item, more, onPick, moves }: { item: InboxItemView; more: number; onPick: (item: InboxItemView) => void; moves?: InboxEntryMoves }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const { title } = inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale)
  const { lead, detail } = leadOf(item, title)
  const from = [inboxReason(item, t) ?? detail, more > 0 && t('inbox.entryMore', { count: more })].filter(Boolean).join(' · ')
  return (
    <div className="group/row bg-card border-base hover:border-strong relative flex items-center gap-3 rounded-surface border py-3 pl-4 pr-3 transition-colors duration-snap motion-reduce:transition-none">
      <span className="relative shrink-0 self-start" aria-hidden>
        <InboxItemFace item={item} size="sm" />
        <AttentionDot show={!item.read} className="absolute -left-0.5 -top-0.5" />
      </span>
      <button
        type="button"
        onClick={() => onPick(item)}
        data-item-id={item.id}
        data-testid="inbox-entry"
        className="flex min-w-0 flex-1 flex-col gap-0.5 text-left outline-none after:absolute after:inset-0 after:rounded-surface focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
      >
        <span className="text-foreground line-clamp-2 text-sm font-medium leading-snug" data-testid="inbox-entry-title">
          {lead}
        </span>
        {from && <span className="text-muted-foreground line-clamp-1 text-xs">{from}</span>}
        <span className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
          <InboxDueBadge item={item} />
          <span className="min-w-0 truncate">
          {inboxEntryPlace(item, t('inbox.page.personal'), `${lead} ${from}`)}
          {' · '}
          <time dateTime={item.updatedAt}>{formatRelativeTime(item.updatedAt, locale)}</time>
          </span>
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-2">
        {moves && <EntryMoves item={item} moves={moves} className="z-[1]" />}
        <Button asChild size="sm" variant="secondary" className="max-sm:hidden">
          <span aria-hidden>{t(`inbox.verb.${verbOf(item)}`)}</span>
        </Button>
      </span>
    </div>
  )
}
