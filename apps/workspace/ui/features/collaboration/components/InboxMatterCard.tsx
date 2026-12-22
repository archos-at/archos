'use client'

import type { JSX } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { placeOfItem } from '@/lib/inbox/inbox-state'
import type { InboxItemView } from '@/lib/inbox/types'
import type { InboxMarkClient } from '../hooks/use-mark-answer'
import type { InboxMatter } from '../lib/inbox-matters'
import { InboxEntry, type InboxEntryMoves } from './InboxEntry'
import { InboxNewsRow } from './InboxNewsRow'
import { InboxOpened } from './InboxOpened'
import { InboxRequestCard } from './InboxRequestCard'

export interface InboxMatterCardProps {
  matter: InboxMatter
  /** The item of this matter that is open, or null while the card is shut. */
  open: InboxItemView | null
  viewerId: string | null
  moves: InboxEntryMoves
  markClient?: InboxMarkClient
  laterOpen: boolean
  onLaterOpenChange: (open: boolean) => void
  onPick: (item: InboxItemView) => void
  onShut: () => void
  onAnswered: (item: InboxItemView) => void
}

function Steps({ items, open, onPick }: { items: readonly InboxItemView[]; open: InboxItemView; onPick: (item: InboxItemView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const at = items.findIndex((item) => item.id === open.id)
  const step = (by: number): InboxItemView | undefined => items[at + by]
  return (
    <span className="flex items-center" data-testid="inbox-steps">
      <Button variant="ghost" size="icon" className="size-7" disabled={!step(-1)} onClick={() => onPick(step(-1) as InboxItemView)} aria-label={t('inbox.steps.previous')}>
        <ChevronLeft aria-hidden />
      </Button>
      <span className="text-muted-foreground text-xs tabular-nums">{t('inbox.steps.position', { at: at + 1, of: items.length })}</span>
      <Button variant="ghost" size="icon" className="size-7" disabled={!step(1)} onClick={() => onPick(step(1) as InboxItemView)} aria-label={t('inbox.steps.next')} data-testid="inbox-steps-next">
        <ChevronRight aria-hidden />
      </Button>
    </span>
  )
}

export function InboxMatterCard({ matter, open, viewerId, moves, markClient, laterOpen, onLaterOpenChange, onPick, onShut, onAnswered }: InboxMatterCardProps): JSX.Element {
  const items = matter.requests.length > 0 ? matter.requests : matter.news
  const [face] = items
  const more = items.length - 1
  if (!open) {
    const shut = { item: face, more, onPick, moves: more === 0 ? moves : undefined }
    if (matter.requests.length === 0) return <InboxNewsRow {...shut} />
    return placeOfItem(face) === 'todo' ? <InboxRequestCard {...shut} /> : <InboxEntry {...shut} className="rounded-surface" />
  }
  return (
    <div className="bg-card border-base rounded-surface border p-4 shadow-sm sm:p-5" data-testid="inbox-matter-open" data-matter={matter.key}>
      <InboxOpened
        key={open.id}
        item={open}
        viewerId={viewerId}
        markClient={markClient}
        moves={moves}
        steps={items.length > 1 && items.includes(open) ? <Steps items={items} open={open} onPick={onPick} /> : null}
        happened={items === matter.requests ? matter.news.filter((item) => item.id !== open.id) : []}
        onPick={onPick}
        laterOpen={laterOpen}
        onLaterOpenChange={onLaterOpenChange}
        onAnswered={onAnswered}
        onShut={onShut}
      />
    </div>
  )
}
