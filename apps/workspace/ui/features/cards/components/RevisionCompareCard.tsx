'use client'

import type { FC } from 'react'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { MARK_INK, rgbCss } from '@/features/documents/components/revision-compare/lib/tint'
import { PagePlaceButton } from '@/features/knowledge/components/page-place-button'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
import type { PageRegion } from '@/features/knowledge/lib/page-region'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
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

  return (
    <Card data-testid="revision-compare-card" className={cn(CARD_SHELL, 'gap-3 p-4 sm:p-5')}>
      <div className="flex flex-col gap-1">
        <SectionLabel>{t('cards.revisionCompare.eyebrow')}</SectionLabel>
        <p className="card-title text-foreground">{t('cards.revisionCompare.page', { page })}</p>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {sides.map((side) => (
          <li
            key={side.key}
            data-testid="revision-compare-side"
            data-side={side.key}
            className="min-w-0"
          >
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
          </li>
        ))}
      </ul>
      <ul
        data-testid="revision-compare-summary"
        className="card-caption text-foreground flex list-disc flex-col gap-0.5 pl-5"
      >
        {summary.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </Card>
  )
}
