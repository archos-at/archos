'use client'

import type { FC } from 'react'
import { ChevronRight } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { MARK_INK, rgbCss } from '@/features/documents/components/revision-compare/lib/tint'
import { PagePlaceButton } from '@/features/knowledge/components/page-place-button'
import { PageRegionThumbnail } from '@/features/knowledge'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
import type { PageRegion } from '@/shared/page-region'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { requestRevisionCompare } from '@/lib/documents/compare-request'
import { byImportance, isMinor, type CompareRegion } from '@/lib/documents/revision-compare-types'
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

export const changeRegions = (changes: RevisionCompareData['changes']): PageRegion[] =>
  (changes ?? []).flatMap(({ region }) => {
    const [x, y, w, h] = region
    return [{ box: [x, y, Math.min(1, x + w), Math.min(1, y + h)] as PageRegion['box'] }]
  })

const BOX_CORNERS = [
  [0, 1],
  [2, 1],
  [0, 3],
  [2, 3],
] as const

export const olderRegions = (
  marks: PageRegion[],
  alignment: readonly number[] | null | undefined
): PageRegion[] => {
  if (!alignment || alignment.length !== 6) return marks
  const [a, b, c, d, e, f] = alignment
  const determinant = a * d - b * c
  if (Math.abs(determinant) < 1e-9) return marks
  const back = (x: number, y: number): [number, number] => [
    (d * (x - e) - c * (y - f)) / determinant,
    (a * (y - f) - b * (x - e)) / determinant,
  ]
  return marks.map(({ box }) => {
    const corners = BOX_CORNERS.map(([ix, iy]) => back(box[ix], box[iy]))
    const xs = corners.map(([x]) => Math.min(1, Math.max(0, x)))
    const ys = corners.map(([, y]) => Math.min(1, Math.max(0, y)))
    return {
      box: [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ] as PageRegion['box'],
    }
  })
}

export const sidePlace = (id: string, name: string, page: number): PagePlace => ({
  document: { id, name, shelf: 'stored' },
  page,
  frame: 'page',
  region: null,
})

export const rankedChanges = (
  changes: RevisionCompareData['changes']
): { shown: NonNullable<RevisionCompareData['changes']>; folded: number } => {
  const ranked = byImportance(changes ?? [])
  const worth = ranked.filter((change) => !isMinor(change))
  if (worth.length === 0) return { shown: ranked, folded: 0 }
  return { shown: worth, folded: ranked.length - worth.length }
}

export const compareOverlays = (
  changes: RevisionCompareData['changes'],
  page: number
): CompareRegion[] =>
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
  const marks = changeRegions(changes)
  const before = olderRegions(marks, alignment)
  const sides = [
    { key: 'older', id: olderId, name: olderName || t('cards.revisionCompare.older') },
    { key: 'newer', id: newerId, name: newerName || t('cards.revisionCompare.newer') },
  ] as const
  const sheet = sharedSheetName(olderName, newerName)
  const title = sheet
    ? t('cards.revisionCompare.title', { sheet, page })
    : t('cards.revisionCompare.page', { page })
  const { shown, folded } = rankedChanges(changes)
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
        'duration-quick relative gap-3 p-4 transition-colors ease-out sm:p-5',
        comparable && 'has-[[data-compare-open]:hover]:bg-hover'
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
          <li
            key={side.key}
            data-testid="revision-compare-side"
            data-side={side.key}
            className="min-w-0"
          >
            {comparable ? (
              <div className="flex min-w-0 flex-col gap-1.5 p-1">
                <PageRegionThumbnail
                  place={sidePlace(side.id, side.name, page)}
                  color={MARK_COLOR}
                  maxHeight={THUMBNAIL_MAX_HEIGHT}
                  clip={false}
                  marks={side.key === 'older' ? before : marks}
                  lazy={!eager}
                  label={t('cards.revisionCompare.side', { side: side.name, page })}
                />
                <span className="card-caption text-muted-foreground px-0.5">{side.name}</span>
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
                <span className="card-caption text-muted-foreground px-0.5">{side.name}</span>
              </PagePlaceButton>
            )}
          </li>
        ))}
      </ul>
      {shown.length > 0 ? (
        <div className="flex flex-col gap-1">
          <ul
            data-testid="revision-compare-summary"
            className="card-caption text-foreground flex list-disc flex-col gap-0.5 pl-5"
          >
            {shown.map((change, index) => (
              <li key={index} data-testid="revision-compare-change">
                {change.label}
              </li>
            ))}
          </ul>
          {folded > 0 && (
            <p
              className="card-caption text-muted-foreground pl-5"
              data-testid="revision-compare-minor"
            >
              {t('cards.revisionCompare.minor', { count: folded })}
            </p>
          )}
        </div>
      ) : (
        <ul
          data-testid="revision-compare-summary"
          className="card-caption text-foreground flex list-disc flex-col gap-0.5 pl-5"
        >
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
            'card-caption text-foreground inline-flex min-h-8 items-center gap-1 self-start font-medium pointer-coarse:min-h-11',
            'after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
            'rounded-control focus-visible:after:ring-ring outline-none focus-visible:after:ring-2'
          )}
        >
          {t('cards.revisionCompare.openCompare')}
          <ChevronRight aria-hidden className="size-3.5" />
        </button>
      )}
    </Card>
  )
}
