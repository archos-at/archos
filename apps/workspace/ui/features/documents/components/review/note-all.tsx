'use client'

import { ChevronRight } from 'lucide-react'
import { useState, type JSX, type ReactNode } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { Translator } from '@/i18n/translate'
import type { AnnotationView } from '@/lib/annotations/types'
import type { BulkBy, BulkGroup } from '@/lib/drawing-reviews/changes-wire'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../hooks/use-document-review'
import { groupChanges, type ChangeGroup } from '../../lib/revision-changes'

/** From this many changes to note, the list offers them by area or by kind (v21). */
export const GROUP_CHANGES_FROM = 10

const LABEL_MAX = 60

type Change = Pick<AnnotationView, 'id' | 'change'>

function guardedWords(t: Translator, changes: readonly Change[]): string | null {
  const guards = changes.flatMap((change) => (change.change?.guard ? [change.change.guard] : []))
  if (guards.length === 0) return null
  const [only] = guards
  return guards.every((guard) => guard === only)
    ? t(`review.revisionChanges.bulk.guarded.${only}`, { count: guards.length })
    : t('review.balls.noteAllGuarded', { count: guards.length })
}

export function groupLabel(t: Translator, group: Pick<ChangeGroup<Change>, 'area' | 'kind'>): string {
  if (group.kind) return t(`review.revisionChanges.bulk.kinds.${group.kind}`)
  return group.area ?? t('review.revisionChanges.bulk.elsewhere')
}

/** "Note all 4": a guarded change (a level, a dimension, a fire rating) is skipped; a group is kept as one bulk note. */
export function NoteAll({
  review,
  changes,
  group = null,
  by = null,
  onBy,
  compact = false,
}: {
  review: DocumentReview
  changes: readonly Change[]
  group?: BulkGroup | null
  by?: BulkBy | null
  onBy?: (by: BulkBy) => void
  compact?: boolean
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'failed'>('idle')
  const notes = changes.filter((change) => !change.change?.guard).length
  if (notes === 0) return null
  const guarded = guardedWords(t, changes)
  const day = formatShortDay(localCalendarDay(), locale)
  const note = async () => {
    setState('sending')
    try {
      await review.round.note(
        changes.map((change) => change.id),
        true,
        group ?? undefined
      )
      setState('idle')
      setOpen(false)
    } catch {
      setState('failed')
    }
  }
  const trigger = (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={cn('h-6 px-2 text-xs', compact && 'bg-desk shadow-none')}
      disabled={state === 'sending'}
      onClick={guarded === null ? () => void note() : undefined}
      data-attr={`review-note-${group ? 'group' : 'all'}`}
      data-testid={group ? 'review-note-group' : 'review-note-all'}
    >
      {group ? t('review.revisionChanges.bulk.noteGroup', { count: changes.length }) : t('review.balls.noteAll', { count: changes.length })}
    </Button>
  )
  const toggle = onBy && changes.length >= GROUP_CHANGES_FROM && <GroupToggle by={by ?? 'area'} onBy={onBy} />
  const recorded =
    notes > 1 &&
    (group
      ? t('review.revisionChanges.bulk.recorded', { count: notes, label: group.label, day })
      : t('review.revisionChanges.bulk.recordedAll', { count: notes, day }))
  const failure = (
    <Arrival>
      {state === 'failed' && (
        <p role="alert" className="text-destructive mt-2 text-xs">
          {t('review.balls.noteFailed')}
        </p>
      )}
    </Arrival>
  )
  const confirm =
    guarded === null ? (
      <span className="flex flex-col items-end">
        {trigger}
        {failure}
      </span>
    ) : (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent align="end" className="w-68 p-4" data-testid="review-note-all-confirm">
          <p className="text-sm font-medium">
            {group
              ? t('review.revisionChanges.bulk.ask', { count: changes.length, label: group.label })
              : t('review.balls.noteAllAsk', { count: changes.length })}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {t('review.balls.noteAllBody', { count: notes })} <span className="text-warning font-medium">{guarded}</span> {recorded || null}
          </p>
          {failure}
          <div className="mt-3 flex gap-2">
            <Button type="button" size="sm" disabled={state === 'sending'} onClick={() => void note()} data-attr="review-note-all-confirm">
              {t('review.balls.noteSome', { count: notes })}
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)} data-attr="review-note-all-cancel">
              {t('review.balls.cancel')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    )
  if (!toggle) return confirm
  return (
    <span className="flex items-center gap-3">
      {toggle}
      {confirm}
    </span>
  )
}

export function GroupToggle({ by, onBy }: { by: BulkBy; onBy: (by: BulkBy) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const option = (value: BulkBy, label: string) => (
    <button
      type="button"
      aria-pressed={by === value}
      onClick={() => onBy(value)}
      data-attr={`review-note-by-${value}-pick`}
      className={cn(
        'rounded-inline focus-visible:ring-ring/60 min-h-5 focus-visible:ring-2 pointer-coarse:min-h-11',
        by === value ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      {label}
    </button>
  )
  return (
    <span role="group" aria-label={t('review.revisionChanges.bulk.groupBy')} className="flex items-center gap-1 text-xs whitespace-nowrap" data-testid="review-note-by">
      {option('area', t('review.revisionChanges.bulk.byArea'))}
      <span aria-hidden className="text-muted-foreground">
        ·
      </span>
      {option('kind', t('review.revisionChanges.bulk.byKind'))}
    </span>
  )
}

/** The changes to note in groups (v21): "Unit 4 · 6" folded, each with its own "Note all 6" and one confirm. */
export function ChangeGroups<T extends Change>({
  review,
  changes,
  by,
  renderItems,
}: {
  review: DocumentReview
  changes: readonly T[]
  by: BulkBy
  renderItems: (items: T[]) => ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [open, setOpen] = useState<string | null>(null)
  const groups = groupChanges(changes, by)
  return (
    <ul data-testid="review-change-groups" data-by={by}>
      {groups.map((group) => {
        const label = groupLabel(t, group)
        const expanded = open === group.key
        return (
          <Collapsible asChild key={group.key} open={expanded}>
            <li className="group/area shadow-[inset_0_1px_0_var(--border)] first:shadow-none" data-testid="review-change-group">
              <div className="flex min-h-11 items-center gap-2 pr-3">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : group.key)}
                  data-attr="review-change-group-toggle"
                  className="hover:bg-hover focus-visible:ring-ring/60 flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-4 text-left text-[13px] focus-visible:ring-2"
                >
                  <ChevronRight className={cn('text-muted-foreground size-4 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none', expanded && 'rotate-90')} aria-hidden />
                  <span className="truncate font-medium">{label}</span>
                  <span className="text-muted-foreground">· {group.items.length}</span>
                </button>
                <span className="opacity-0 transition-opacity duration-quick ease-out motion-reduce:transition-none group-focus-within/area:opacity-100 group-hover/area:opacity-100 pointer-coarse:opacity-100">
                  <NoteAll review={review} changes={group.items} group={{ by, label: label.slice(0, LABEL_MAX) }} compact />
                </span>
              </div>
              <CollapsibleContent>{renderItems(group.items)}</CollapsibleContent>
            </li>
          </Collapsible>
        )
      })}
    </ul>
  )
}
