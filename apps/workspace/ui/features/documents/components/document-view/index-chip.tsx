'use client'

import { useRef, type JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { CLAUSE_JOIN, formatCalendarDay } from '@/lib/format'
import type { OriginNow } from '@/lib/file-server/wire'
import { printedRevisionCode } from '@/lib/documents/revision-facts'
import { cn } from '@/lib/utils'
import type { FileItem } from '../../file-types'
import type { DocumentReview } from '../../hooks/use-document-review'
import { serverHasNothingNewer } from '../../lib/nothing-newer'
import { revisionName, type ChangePage } from '../../lib/revision-change-list'
import { indexOf, useComparedNames, useComparedWords, useNewerIndex, useRevisionWords } from './revision-names'
import { useChipFit } from './index-chip-fit'
import type { PlanChanges } from './use-plan-changes'

const CHIP =
  'index-chip rounded-control inline-flex h-8 max-w-[min(32rem,calc(100cqw-1.5rem))] min-w-0 items-center gap-1 overflow-hidden px-2.5 text-sm whitespace-nowrap pointer-coarse:h-11'
const PRESSABLE = 'bg-card/95 text-foreground shadow-sm backdrop-blur-sm'
const QUIET = 'bg-desk/80 text-muted-foreground'

const comparedScale = (pages: readonly ChangePage[]): string | null => {
  const scale = pages.find((page) => page.comparison.scale)?.comparison.scale
  return scale ? `1:${scale}` : null
}

/** The plan's sheet, scale and Index at its top left, then what changed or that a newer exists; the Index never shortens. */
export function IndexChip({
  file,
  review,
  changes,
  serverOrigin,
  inProject = false,
  onOpenDocument,
}: {
  file: Pick<FileItem, 'id' | 'revisionFacts' | 'revision'>
  review: Pick<DocumentReview, 'revisions' | 'revisionChanges'>
  changes: Pick<PlanChanges, 'pages' | 'summary' | 'newest' | 'open' | 'openList' | 'close'>
  serverOrigin?: OriginNow | null
  inProject?: boolean
  onOpenDocument?: (documentId: string) => void
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const { locale } = useLocale()
  const comparedWords = useComparedWords()
  const { revisions } = review
  const facts = file.revisionFacts ?? null
  const nameOf = useRevisionWords()
  const compared = useComparedNames({ file, review, changes })
  const replacedBy = file.revision?.supersededBy ?? null
  const newest = file.revision?.newest ?? null
  const target = replacedBy && newest?.standing === 'confirmed' ? newest : replacedBy
  const readIndex = useNewerIndex(target && !newest?.index ? target.id : null)
  const newerIndex = newest?.index ?? readIndex

  const shownIndex = revisions.isCurrent
    ? (indexOf(revisions.shown) ?? printedRevisionCode(facts?.revision) ?? changes.summary.declared.after)
    : indexOf(revisions.shown)
  const shown = revisions.isCurrent ? compared.newer : nameOf(revisionName(shownIndex, revisions.shown?.number))
  const sheet = facts?.title ?? facts?.documentNumber ?? null
  const scale = facts?.scale ?? comparedScale(changes.pages)
  const lead = [sheet, scale && t('chip.scale', { scale })].filter((clause): clause is string => Boolean(clause))

  if (replacedBy || !revisions.isCurrent) {
    const newer = replacedBy
      ? nameOf(revisionName(newerIndex, null))
      : nameOf(revisionName(indexOf(revisions.current), revisions.current?.number))
    const open = replacedBy ? (onOpenDocument ? () => onOpenDocument((target ?? replacedBy).id) : null) : revisions.backToCurrent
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

  if (newest) {
    const name = nameOf(revisionName(newest.index, null))
    const unclear = newest.standing === 'unclear'
    return (
      <ChipFace
        lead={lead}
        index={shown}
        tail={unclear ? t('chip.unclear') : name ? t('chip.unconfirmed', { name }) : t('chip.unconfirmedPlain')}
        state={unclear ? 'unclear' : 'newer-unconfirmed'}
        label={unclear ? t('chip.openUnclear') : t('chip.openNewer')}
        onPress={onOpenDocument ? () => onOpenDocument(newest.id) : null}
        attr="document-index-chip-unconfirmed"
      />
    )
  }

  const { summary } = changes
  const day = facts?.revisionDate ? formatCalendarDay(facts.revisionDate, locale) : null
  if (summary.state === 'none' && lead.length === 0 && !shownIndex && !day) return null
  const tail = comparedWords(summary, compared.older) ?? (shownIndex && inProject ? t(serverOrigin && serverHasNothingNewer(serverOrigin, facts?.revisionDate ?? null) ? 'chip.newestAnywhere' : 'chip.newest') : null)
  return (
    <ChipFace
      lead={lead}
      index={[shown, day].filter(Boolean).join(CLAUSE_JOIN) || null}
      tail={tail}
      state={summary.state}
      label={changes.open ? t('list.close') : t('chip.openList')}
      expanded={changes.open}
      onPress={summary.state === 'none' ? null : () => (changes.open ? changes.close() : changes.openList('chip'))}
      attr="document-index-chip-changes"
    />
  )
}

function Dot(): JSX.Element {
  return (
    <span aria-hidden className="text-muted-foreground">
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
  lead: readonly string[]
  index: string | null
  tail: string | null
  state: string
  label: string
  expanded?: boolean
  onPress: (() => void) | null
  attr: string
}): JSX.Element | null {
  const chipRef = useRef<HTMLElement | null>(null)
  const leadRef = useRef<HTMLSpanElement | null>(null)
  const { leadShown, onPaper } = useChipFit(chipRef, leadRef, [lead.join('|'), index, tail].join('|'))
  if (lead.length === 0 && !index && !tail) return null
  const words = (
    <>
      {lead.length > 0 && (
        <span
          ref={leadRef}
          data-testid="document-index-chip-sheet"
          data-dropped={leadShown ? undefined : true}
          className={cn('inline-flex shrink-0 items-center gap-1 @max-sm:sr-only', !leadShown && 'sr-only')}
        >
          {lead.map((clause, at) => (
            <span key={at} className="contents">
              {at > 0 && <Dot />}
              <span>{clause}</span>
            </span>
          ))}
          {(index || tail) && <Dot />}
        </span>
      )}
      {index && (
        <span className={cn('shrink-0', !onPress && 'text-foreground')} data-testid="document-index-chip-index">
          {index}
        </span>
      )}
      {index && tail && <Dot />}
      {tail && (
        <span className={cn(lead.length > 0 && leadShown ? 'shrink-0' : 'min-w-0 truncate', onPress && 'font-medium')}>{tail}</span>
      )}
    </>
  )
  if (!onPress) {
    return (
      <span
        ref={(node) => {
          chipRef.current = node
        }}
        className={cn(CHIP, QUIET)}
        data-testid="document-index-chip"
        data-state={state}
        data-on-paper={onPaper || undefined}
      >
        {words}
      </span>
    )
  }
  return (
    <button
      ref={(node) => {
        chipRef.current = node
      }}
      type="button"
      onClick={onPress}
      title={label}
      aria-expanded={expanded}
      data-testid="document-index-chip"
      data-state={state}
      data-attr={attr}
      data-on-paper={onPaper || undefined}
      className={cn(CHIP, PRESSABLE, 'hover:bg-desk focus-visible:ring-ring/60 cursor-pointer focus-visible:ring-2')}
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
