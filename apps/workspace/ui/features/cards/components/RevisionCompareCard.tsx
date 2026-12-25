'use client'

import { useEffect, useLayoutEffect, useRef, type FC } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { HeightExpand } from '@/components/motion/height-arrival'
import { Card } from '@/components/ui/card'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { PlaceDot } from '@/components/ui/place-dot'
import { showCitedInView } from '@/features/chat/cited-in-view'
import { hoverChange, pointChange, useComparedOnPlan, useLookedAtChange } from '@/features/chat/compared-on-plan'
import { MARK_INK, rgbCss } from '@/features/documents/components/revision-compare/lib/tint'
import { PageRegionThumbnail, type NumberedPageRegion } from '@/features/knowledge'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { returnSheet, sendSheet, useIsSheetInTheAir, useIsSheetOnItsWay, useSheetFlight } from '@/features/documents/lib/sheet-flight'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { requestRevisionCompare } from '@/lib/documents/compare-request'
import { NO_VISIBLE_CHANGE, isMinor, numberRegions, worthALook, type NumberedRegion } from '@/lib/documents/revision-compare-types'
import { sharedSheetName } from '@/lib/documents/sheet-name'
import { cn } from '@/lib/utils'
import { comparedRegions, comparisonKey } from '@/shared/cards/compared-on-plan'
import type { AnswerCard } from '@/shared/cards/schemas'

type RevisionCompareData = Extract<AnswerCard, { type: 'revision_compare' }>

interface RevisionCompareCardProps {
  olderId: RevisionCompareData['older_id']
  newerId: RevisionCompareData['newer_id']
  olderName?: RevisionCompareData['older_name']
  newerName?: RevisionCompareData['newer_name']
  page: RevisionCompareData['page']
  changes: RevisionCompareData['changes']
  summary: RevisionCompareData['summary']
  eager?: boolean
}

const THUMBNAIL_MAX_HEIGHT = 272

const MARK_COLOR = rgbCss(MARK_INK)

/** The changes worth a look, numbered as the comparison they open in numbers them, and how many small ones only that comparison shows. */
export const numberedChanges = (changes: RevisionCompareData['changes'], page: number): { listed: NumberedRegion[]; minor: number } => {
  const { worth, minor } = worthALook(numberRegions(comparedRegions(changes, page)), ({ region }) => region)
  return { listed: worth, minor }
}

export const changeRegions = (changes: readonly NumberedRegion[]): NumberedPageRegion[] =>
  changes.map(({ number, region }) => {
    const { x, y, w, h } = region
    return { box: [x, y, Math.min(1, x + w), Math.min(1, y + h)], number, quiet: isMinor(region) }
  })

export const sidePlace = (id: string, name: string, page: number): PagePlace => ({
  document: { id, name, shelf: 'stored' },
  page,
  frame: 'page',
  region: null,
})

const sheetIn = (picture: HTMLElement | null): HTMLElement | null => picture?.querySelector<HTMLElement>('[data-slot=page-sheet]') ?? null

const ROW = 'flex w-full items-start gap-2.5 px-4 py-2 text-left text-sm transition-colors duration-quick ease-out motion-reduce:transition-none'

/** What a comparison found, as one numbered list. A press shows the change on the plan beside the chat; while the plan stands there, the card needs no picture of its own. */
export const RevisionCompareCard: FC<RevisionCompareCardProps> = ({ olderId, newerId, olderName, newerName, page, changes, summary, eager }) => {
  const t = useTranslations(chatCopy)
  const key = comparisonKey(olderId, newerId, page)
  const { listed, minor } = numberedChanges(changes, page)
  const isInView = useFilePreviewStore((state) => state.file?.id === newerId && !state.hidden)
  const isDrawn = useComparedOnPlan((state) => state.drawnOn[newerId] === key)
  const onPlan = isDrawn && isInView
  const picture = useRef<HTMLButtonElement | null>(null)
  const isOnItsWay = useIsSheetOnItsWay(newerId)
  const isInTheAir = useIsSheetInTheAir(newerId)
  const hasLeft = useSheetFlight((state) => state.hasLeft)
  const { pressed, hovered } = useLookedAtChange(key)
  const wasOnPlan = useRef(onPlan)
  useLayoutEffect(() => {
    if (wasOnPlan.current && !onPlan) returnSheet(sheetIn(picture.current), { documentId: newerId, page })
    wasOnPlan.current = onPlan
  }, [onPlan, newerId, page])
  const list = useRef<HTMLOListElement | null>(null)
  useEffect(() => {
    if (onPlan && document.activeElement === picture.current) list.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [onPlan])
  const sheet = sharedSheetName(olderName, newerName)
  const title = sheet ? t('cards.revisionCompare.title', { sheet, page }) : t('cards.revisionCompare.page', { page })
  const older = olderName ?? t('cards.revisionCompare.older')
  const newer = newerName ?? t('cards.revisionCompare.newer')
  const comparable = Boolean(olderName && newerName)
  const openCompare = (): void => {
    if (!olderName || !newerName) return
    requestRevisionCompare({
      older: { id: olderId, filename: olderName },
      newer: { id: newerId, filename: newerName },
      overlays: comparedRegions(changes, page),
      page,
    })
  }
  const show = (number: number | null): void => {
    if (onPlan) {
      const stepsBack = number !== null && pressed === number
      pointChange(key, stepsBack ? null : number)
      if (stepsBack) hoverChange(key, number, false)
      return
    }
    pointChange(key, number)
    sendSheet(sheetIn(picture.current), { documentId: newerId, page })
    void showCitedInView({ documentId: newerId, documentName: newer, page }).then(({ outcome }) => {
      if (outcome === 'refused' || outcome === 'failed') openCompare()
    })
  }

  return (
    <Card data-testid="revision-compare-card" data-shows-beside="" className="bg-card border-base gap-0 overflow-hidden border p-0 shadow-none">
      <HeightExpand open={!(isOnItsWay ? hasLeft : onPlan)} testId="revision-compare-picture">
        <button
          ref={picture}
          type="button"
          data-testid="revision-compare-show"
          data-attr="revision-compare-show"
          data-focus-inset=""
          aria-label={t('cards.revisionCompare.open', { side: newer, page })}
          tabIndex={onPlan ? -1 : undefined}
          onClick={() => show(null)}
          className={cn('duration-quick border-base flex w-full justify-center border-b p-3 transition-colors ease-out motion-reduce:transition-none', !isInTheAir && 'hover:bg-hover', FOCUS_RING_INSET)}
        >
          <PageRegionThumbnail
            place={sidePlace(newerId, newer, page)}
            color={MARK_COLOR}
            maxHeight={THUMBNAIL_MAX_HEIGHT}
            clip={false}
            className={cn(isInTheAir && 'invisible')}
            marks={changeRegions(listed)}
            lazy={!eager}
            label={t('cards.revisionCompare.side', { side: newer, page })}
          />
        </button>
      </HeightExpand>
      <div className="flex flex-col gap-0.5 px-4 pt-3 pb-2">
        <p className="text-foreground text-sm font-medium" data-testid="revision-compare-title">
          {title}
        </p>
        <p className="card-caption text-muted-foreground [overflow-wrap:anywhere]" title={`${older} → ${newer}`}>
          {t('cards.revisionCompare.against', { name: older })}
        </p>
      </div>
      {listed.length > 0 ? (
        <ol ref={list} data-testid="revision-compare-summary" className="pb-1.5">
          {listed.map(({ number, region }) => (
            <li key={number} data-testid="revision-compare-change">
              <button
                type="button"
                data-attr="revision-compare-change"
                data-focus-inset=""
                data-lit={hovered === number || undefined}
                aria-pressed={onPlan && pressed === number}
                onPointerMove={() => hovered !== number && !isInTheAir && hoverChange(key, number, true)}
                onPointerLeave={() => hoverChange(key, number, false)}
                onFocus={() => hoverChange(key, number, true)}
                onBlur={() => hoverChange(key, number, false)}
                onClick={() => show(number)}
                className={cn(ROW, 'data-lit:bg-hover aria-pressed:bg-selected dark:aria-pressed:bg-foreground/10 pointer-coarse:min-h-11', FOCUS_RING_INSET)}
              >
                <PlaceDot mark={number} quiet={isMinor(region)} />
                <span className={cn('min-w-0', isMinor(region) ? 'text-muted-foreground' : 'text-foreground font-medium')}>
                  {region.label}
                </span>
              </button>
            </li>
          ))}
          {minor > 0 && !comparable && (
            <li className="card-caption text-muted-foreground py-2 pr-4 pl-[46px]" data-testid="revision-compare-minor">
              {t('cards.revisionCompare.minor', { count: minor })}
            </li>
          )}
        </ol>
      ) : (
        <ul data-testid="revision-compare-summary" className="pb-1.5">
          {summary.map((line, index) => (
            <li key={index} className={ROW}>
              {line === NO_VISIBLE_CHANGE && <Check aria-hidden className="text-muted-foreground mt-0.5 size-4 shrink-0" />}
              <span className="first-letter:uppercase">{line}</span>
            </li>
          ))}
        </ul>
      )}
      {comparable && (
        <button
          type="button"
          data-testid="revision-compare-open"
          data-attr="revision-compare-open"
          data-focus-inset=""
          aria-label={t('cards.revisionCompare.openCompareLabel', { title })}
          onClick={openCompare}
          className={cn(ROW, 'border-base text-muted-foreground hover:text-foreground hover:bg-hover items-center gap-1 border-t pointer-coarse:min-h-11', FOCUS_RING_INSET)}
        >
          {minor > 0 ? t('cards.revisionCompare.openAllInCompare', { count: listed.length + minor }) : t('cards.revisionCompare.openCompare')}
          <ChevronRight aria-hidden className="size-3.5" />
        </button>
      )}
    </Card>
  )
}
