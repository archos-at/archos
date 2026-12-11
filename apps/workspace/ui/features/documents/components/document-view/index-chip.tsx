'use client'

import type { JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { cn } from '@/lib/utils'
import type { FileItem } from '../../file-types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { revisionName, type ChangePage } from '../../lib/revision-change-list'
import { indexOf, useComparedNames, useNewerIndex, useRevisionWords } from './revision-names'
import type { PlanChanges } from './use-plan-changes'

const CHIP =
  'bg-card/95 text-foreground rounded-control inline-flex h-8 max-w-[min(32rem,calc(100cqw-1.5rem))] min-w-0 items-center gap-1.5 px-2.5 text-sm whitespace-nowrap shadow-sm backdrop-blur-sm pointer-coarse:h-11'

const comparedScale = (pages: readonly ChangePage[]): string | null => {
  const scale = pages.find((page) => page.comparison.scale)?.comparison.scale
  return scale ? `1:${scale}` : null
}

/** The plan's sheet, scale and Index at its top left, then what changed or that a newer exists; the Index never shortens. */
export function IndexChip({
  file,
  review,
  changes,
  onOpenDocument,
}: {
  file: Pick<FileItem, 'id' | 'revisionFacts' | 'revision'>
  review: Pick<DocumentReview, 'revisions' | 'revisionChanges'>
  changes: Pick<PlanChanges, 'pages' | 'summary' | 'newest' | 'open' | 'openList' | 'close'>
  onOpenDocument?: (documentId: string) => void
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const { revisions } = review
  const facts = file.revisionFacts ?? null
  const nameOf = useRevisionWords()
  const compared = useComparedNames({ file, review, changes })
  const replacedBy = file.revision?.supersededBy ?? null
  const newerIndex = useNewerIndex(replacedBy?.id ?? null)

  const shownIndex = revisions.isCurrent
    ? (indexOf(revisions.shown) ?? facts?.revision ?? changes.summary.declared.after)
    : indexOf(revisions.shown)
  const shown = revisions.isCurrent ? compared.newer : nameOf(revisionName(shownIndex, revisions.shown?.number))
  const sheet = facts?.title ?? facts?.documentNumber ?? null
  const scale = facts?.scale ?? comparedScale(changes.pages)
  const lead = [sheet, scale && t('chip.scale', { scale })].filter(Boolean).join(' · ')

  if (replacedBy || !revisions.isCurrent) {
    const newer = replacedBy
      ? nameOf(revisionName(newerIndex, null))
      : nameOf(revisionName(indexOf(revisions.current), revisions.current?.number))
    const open = replacedBy ? (onOpenDocument ? () => onOpenDocument(replacedBy.id) : null) : revisions.backToCurrent
    return (
      <ChipFace
        lead={lead}
        index={shown}
        tail={newer ? t('chip.newer', { name: newer }) : t('chip.newerPlain')}
        state="older"
        label={t('chip.openNewer')}
        onPress={open}
        attr="document-index-chip-newer"
      />
    )
  }

  const { summary } = changes
  if (summary.state === 'none' && !sheet && !scale && !shownIndex) return null
  const tail =
    summary.state === 'pending'
      ? t('chip.pending')
      : summary.state === 'scan' || summary.state === 'notCompared'
        ? t('chip.notCompared')
        : summary.state === 'compared' && summary.changes > 0
          ? t('chip.changes', { count: summary.changes })
          : null
  return (
    <ChipFace
      lead={lead}
      index={shown}
      tail={tail}
      state={summary.state}
      label={changes.open ? t('list.close') : t('chip.openList')}
      expanded={changes.open}
      onPress={summary.state === 'none' ? null : () => (changes.open ? changes.close() : changes.openList('chip'))}
      attr="document-index-chip-changes"
    />
  )
}

function Dot({ className }: { className?: string }): JSX.Element {
  return (
    <span aria-hidden className={cn('text-muted-foreground', className)}>
      ·
    </span>
  )
}

function ChipFace({
  lead,
  index,
  tail,
  state,
  label,
  expanded,
  onPress,
  attr,
}: {
  lead: string
  index: string | null
  tail: string | null
  state: string
  label: string
  expanded?: boolean
  onPress: (() => void) | null
  attr: string
}): JSX.Element | null {
  if (!lead && !index && !tail) return null
  const words = (
    <>
      {lead && (
        <>
          <span className="min-w-0 shrink-[100] truncate @max-sm:sr-only" data-testid="document-index-chip-sheet">
            {lead}
          </span>
          {(index || tail) && <Dot className="@max-sm:hidden" />}
        </>
      )}
      {index && (
        <span className="shrink-0" data-testid="document-index-chip-index">
          {index}
        </span>
      )}
      {index && tail && <Dot />}
      {tail && <span className={cn('min-w-0 truncate', onPress && 'font-medium')}>{tail}</span>}
    </>
  )
  if (!onPress) {
    return (
      <span className={CHIP} data-testid="document-index-chip" data-state={state}>
        {words}
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={onPress}
      title={label}
      aria-expanded={expanded}
      data-testid="document-index-chip"
      data-state={state}
      data-attr={attr}
      className={cn(CHIP, 'hover:bg-desk focus-visible:ring-ring/60 cursor-pointer outline-none focus-visible:ring-2')}
    >
      {words}
      <ChevronRight
        aria-hidden
        data-testid="document-index-chip-more"
        className={cn(
          'text-muted-foreground duration-quick size-3.5 shrink-0 transition-transform ease-out motion-reduce:transition-none',
          expanded && 'rotate-90'
        )}
      />
    </button>
  )
}
