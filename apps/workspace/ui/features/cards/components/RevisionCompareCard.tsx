'use client'

import type { FC } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { PlaceDot } from '@/components/ui/place-dot'
import { SectionLabel } from '@/components/ui/section-label'
import { MARK_INK, rgbCss } from '@/features/documents/components/revision-compare/lib/tint'
import { PagePlaceButton } from '@/features/knowledge/components/page-place-button'
import { PageRegionThumbnail, type NumberedPageRegion } from '@/features/knowledge'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { requestRevisionCompare } from '@/lib/documents/compare-request'
import { NO_VISIBLE_CHANGE, isMinor, numberRegions, type CompareRegion, type NumberedRegion } from '@/lib/documents/revision-compare-types'
import { placeOnOlder } from '@/lib/documents/older-place'
import { sharedSheetName } from '@/lib/documents/sheet-name'
import { cn } from '@/lib/utils'
import type { AnswerCard } from '@/shared/cards/schemas'
import { CARD_SHELL } from './card-chrome'

type RevisionCompareData = Extract<AnswerCard, { type: 'revision_compare' }>

interface RevisionCompareCardProps {
  olderId: RevisionCompareData['older_id']
  newerId: RevisionCompareData['newer_id']
  olderName?: RevisionCompareData['older_name']
  newerName?: RevisionCompareData['newer_name']
  page: RevisionCompareData['page']
  changes: RevisionCompareData['changes']
  summary: RevisionCompareData['summary']
  alignment?: RevisionCompareData['alignment']
  eager?: boolean
}

const THUMBNAIL_MAX_HEIGHT = 260

const MARK_COLOR = rgbCss(MARK_INK)

const LISTED_MINOR = 3

/** Every change of the page, numbered as the comparison they open in numbers them; many minor ones share one line. */
export const numberedChanges = (
  changes: RevisionCompareData['changes'],
  page: number,
): { marked: NumberedRegion[]; listed: NumberedRegion[]; folded: number } => {
  const marked = numberRegions(compareOverlays(changes, page))
  const worth = marked.filter(({ region }) => !isMinor(region))
  const minor = marked.length - worth.length
  const listsAll = worth.length === 0 || minor <= LISTED_MINOR
  return { marked, listed: listsAll ? marked : worth, folded: listsAll ? 0 : minor }
}

export const changeRegions = (changes: readonly NumberedRegion[]): NumberedPageRegion[] =>
  changes.map(({ number, region }) => {
    const { x, y, w, h } = region
    return { box: [x, y, Math.min(1, x + w), Math.min(1, y + h)], number, quiet: isMinor(region) }
  })

export const olderRegions = (
  marks: NumberedPageRegion[],
  alignment: readonly number[] | null | undefined,
): NumberedPageRegion[] =>
  marks.map((mark) => {
    const [left, top, right, bottom] = mark.box
    const { x, y, w, h } = placeOnOlder({ x: left, y: top, w: right - left, h: bottom - top }, alignment)
    return { ...mark, box: [x, y, x + w, y + h] }
  })

export const sidePlace = (id: string, name: string, page: number): PagePlace => ({
  document: { id, name, shelf: 'stored' },
  page,
  frame: 'page',
  region: null,
})

export const compareOverlays = (changes: RevisionCompareData['changes'], page: number): CompareRegion[] =>
  (changes ?? []).map(({ region: [x, y, w, h], label, triage }) => ({
    page,
    x,
    y,
    w,
    h,
    label,
    ...(triage ? { triage } : {}),
  }))

export const RevisionCompareCard: FC<RevisionCompareCardProps> = ({
  olderId,
  newerId,
  olderName,
  newerName,
  page,
  changes,
  summary,
  alignment,
  eager,
}) => {
  const t = useTranslations(chatCopy)
  const { marked, listed, folded } = numberedChanges(changes, page)
  const marks = changeRegions(marked)
  const before = olderRegions(marks, alignment)
  const sides = [
    { key: 'older', id: olderId, name: olderName || t('cards.revisionCompare.older') },
    { key: 'newer', id: newerId, name: newerName || t('cards.revisionCompare.newer') },
  ] as const
  const sheet = sharedSheetName(olderName, newerName)
  const title = sheet ? t('cards.revisionCompare.title', { sheet, page }) : t('cards.revisionCompare.page', { page })
  const comparable = Boolean(olderName && newerName)
  const openCompare = (): void => {
    if (!olderName || !newerName) return
    requestRevisionCompare({
      older: { id: olderId, filename: olderName },
      newer: { id: newerId, filename: newerName },
      overlays: compareOverlays(changes, page),
      page,
    })
  }

  return (
    <Card
      data-testid="revision-compare-card"
      className={cn(
        CARD_SHELL,
        'relative gap-3 p-4 transition-colors duration-quick ease-out sm:p-5',
        comparable && 'has-[[data-compare-open]:hover]:bg-hover has-[[data-compare-open]:active]:bg-pressed',
      )}
    >
      <div className="flex flex-col gap-1">
        <SectionLabel>{t('cards.revisionCompare.eyebrow')}</SectionLabel>
        <p className="card-title text-foreground" data-testid="revision-compare-title">
          {title}
        </p>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {sides.map((side) => (
          <li key={side.key} data-testid="revision-compare-side" data-side={side.key} className="min-w-0">
            {comparable ? (
              <div className="flex min-w-0 flex-col gap-1.5">
                <PageRegionThumbnail
                  place={sidePlace(side.id, side.name, page)}
                  color={MARK_COLOR}
                  maxHeight={THUMBNAIL_MAX_HEIGHT}
                  clip={false}
                  marks={side.key === 'older' ? before : marks}
                  lazy={!eager}
                  label={t('cards.revisionCompare.side', { side: side.name, page })}
                />
                <span className="card-caption text-muted-foreground">{side.name}</span>
              </div>
            ) : (
              <PagePlaceButton
                place={sidePlace(side.id, side.name, page)}
                marks={side.key === 'older' ? before : marks}
                color={MARK_COLOR}
                label={t('cards.revisionCompare.open', { side: side.name, page })}
                thumbnailMaxHeight={THUMBNAIL_MAX_HEIGHT}
                eager={eager}
                className="w-full"
              >
                <span className="card-caption text-muted-foreground">{side.name}</span>
              </PagePlaceButton>
            )}
          </li>
        ))}
      </ul>
      {listed.length > 0 ? (
        <div className="flex flex-col gap-1">
          <ol data-testid="revision-compare-summary" className="card-caption text-foreground flex flex-col gap-1.5">
            {listed.map(({ number, region }) => (
              <li key={number} data-testid="revision-compare-change" className="flex items-start gap-2">
                <PlaceDot mark={number} quiet={isMinor(region)} className="-mt-px" />
                <span className={cn('min-w-0', isMinor(region) && 'text-muted-foreground')}>{region.label}</span>
              </li>
            ))}
          </ol>
          {folded > 0 && (
            <p className="card-caption text-muted-foreground pl-7" data-testid="revision-compare-minor">
              {t('cards.revisionCompare.minor', { count: folded })}
            </p>
          )}
        </div>
      ) : summary.length === 1 ? (
        <p data-testid="revision-compare-summary" className="card-caption text-foreground flex items-start gap-2">
          {summary[0] === NO_VISIBLE_CHANGE && <Check aria-hidden className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />}
          <span className="first-letter:uppercase">{summary[0]}</span>
        </p>
      ) : (
        <ul data-testid="revision-compare-summary" className="card-caption text-foreground flex list-disc flex-col gap-0.5 pl-5">
          {summary.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {comparable && (
        <button
          type="button"
          data-compare-open=""
          data-testid="revision-compare-open"
          data-attr="revision-compare-open"
          aria-label={t('cards.revisionCompare.openCompareLabel', { title })}
          onClick={openCompare}
          className={cn(
            'card-caption text-foreground -mb-1.5 inline-flex min-h-8 items-center gap-1 self-start font-medium pointer-coarse:min-h-11',
            'after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
            'rounded-control outline-none! focus-visible:after:ring-2 focus-visible:after:ring-ring',
          )}
        >
          {t('cards.revisionCompare.openCompare')}
          <ChevronRight aria-hidden className="size-3.5" />
        </button>
      )}
    </Card>
  )
}
