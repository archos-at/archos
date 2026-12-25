'use client'

import type { CSSProperties, JSX, ReactNode } from 'react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, FileX2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { PaneCaption, PaperSheet, SheetTag } from './compare-atoms'
import { PageCanvas } from './page-canvas'
import { RegionBoxes } from './region-boxes'
import { MarkPlace, type MarkPlaces } from './mark-place'
import { FindingPlaces, type StageFindings } from './finding-places'
import { percentAlong } from './lib/swipe'
import { SwipeDivider } from './swipe-divider'
import { distinguishingTailLength } from '@/lib/text/middle-truncate'
import { placeOnOlder } from '@/lib/documents/older-place'
import { overlaySource } from './lib/overlay-source'
import { alignmentMatrix, commonStage, hasPage, type PaneDirection } from './lib/pages'
import type { NumberedRegion } from './lib/regions'
import type { ActiveRegion } from './use-active-region'
import type { SideState } from './use-page-sources'
import { shownName, type CompareAlignment, type CompareFile, type CompareMode, type PageSize, type PageSource } from './types'

export interface Side {
  file: CompareFile
  source: PageSource | null
  size: PageSize | null
}

export interface StageProps {
  mode: CompareMode
  arrangement?: PaneDirection
  sides: { older: Side; newer: Side }
  page: number
  stage: PageSize | null
  scale: number
  divider: number
  onDividerChange: (value: number) => void
  regions: NumberedRegion[]
  activeRegion: ActiveRegion
  pannable: boolean
  alignment?: CompareAlignment | null
  markPlace?: MarkPlaces | null
  findings?: StageFindings | null
}

/** The CSS transform that lays the older page, drawn at `older` pixels, on the newer one drawn at `newer`. */
export function alignedTransform(
  alignment: CompareAlignment | null | undefined,
  older: { width: number; height: number },
  newer: { width: number; height: number },
): CSSProperties | undefined {
  const matrix = alignmentMatrix(alignment, older, newer)
  return matrix ? { transform: `matrix(${matrix.map((value) => value.toFixed(6)).join(',')})`, transformOrigin: '0 0' } : undefined
}

const drawnAt = (size: PageSize, scale: number): PageSize => ({ width: size.width * scale, height: size.height * scale })

const DIVIDER_MARGIN = 48
const FRAME_CLASS = 'bg-surface-sunken flex min-h-0 overflow-auto p-4 touch-pan-x touch-pan-y'
const PAN_CLASS = 'cursor-grab data-[panning=true]:cursor-grabbing data-[panning=true]:select-none'

export function Stage(props: StageProps): JSX.Element {
  const { mode, stage, scale } = props
  if (!stage || scale <= 0) {
    return <div className="h-full" data-testid="compare-stage-empty" />
  }
  if (mode === 'side') return <SideBySide {...props} stage={stage} />
  return <SingleSheet {...props} stage={stage} />
}

const tails = (sides: { older: Side; newer: Side }): { older: number; newer: number } => ({
  older: distinguishingTailLength(shownName(sides.older.file), shownName(sides.newer.file)),
  newer: distinguishingTailLength(shownName(sides.newer.file), shownName(sides.older.file)),
})

const sourceHasPage = (side: Side, page: number): boolean =>
  side.source !== null && hasPage(side.source.pageCount, page)

function SideBySide({ sides, page, stage, scale, regions, activeRegion, pannable, markPlace, findings, alignment, arrangement = 'columns' }: StageProps & { stage: PageSize }): JSX.Element {
  const t = useTranslations(filesCopy)
  const olderFrame = useRef<HTMLDivElement | null>(null)
  const newerFrame = useRef<HTMLDivElement | null>(null)
  const olderRegions = useMemo(() => regions.map((entry) => ({ ...entry, region: { ...entry.region, ...placeOnOlder(entry.region, alignment) } })), [regions, alignment])
  const width = stage.width * scale
  const height = stage.height * scale

  const follow = (from: HTMLDivElement | null, to: HTMLDivElement | null): void => {
    if (!from || !to) return
    if (to.scrollTop === from.scrollTop && to.scrollLeft === from.scrollLeft) return
    to.scrollTop = from.scrollTop
    to.scrollLeft = from.scrollLeft
  }

  const pane = (key: 'older' | 'newer', frame: typeof olderFrame, other: typeof olderFrame): ReactNode => {
    const side = sides[key]
    const caption = t(key === 'older' ? 'compare.captionOlder' : 'compare.captionNewer')
    const named = t(key === 'older' ? 'compare.paneOlder' : 'compare.paneNewer', { name: shownName(side.file) })
    return (
      <section aria-label={named} className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid={`pane-${key}`}>
        <PaneCaption caption={caption} name={shownName(side.file)} tail={tails(sides)[key]} />
        <div
          ref={frame}
          data-compare-frame=""
          className={cn(FRAME_CLASS, 'flex-1', pannable && PAN_CLASS)}
          onScroll={() => follow(frame.current, other.current)}
        >
          {side.source && sourceHasPage(side, page) && side.size ? (
            <PaperSheet width={width} height={height}>
              <PageCanvas source={side.source} page={page} size={side.size} scale={scale} label={named} />
              <RegionBoxes regions={key === 'newer' ? regions : olderRegions} repeated={key === 'older'} source={side.source} page={page} scale={scale} view={`side-${key}`} size={drawnAt(side.size, scale)} activeRegion={activeRegion} findings={key === 'newer' ? findings : null} />
              {key === 'newer' && <FindingPlaces findings={findings} size={drawnAt(side.size, scale)} />}
              {markPlace && (key === 'older' || markPlace.newer) && (
                <MarkPlace
                  box={key === 'older' ? markPlace.older : (markPlace.newer ?? markPlace.older)}
                  size={drawnAt(side.size, scale)}
                  label={markPlace.labels[key]}
                  side={key}
                />
              )}
            </PaperSheet>
          ) : (
            <p className="text-muted-foreground text-sm" data-testid={`missing-${key}`}>
              {t('compare.pageMissing', { n: page })}
            </p>
          )}
        </div>
      </section>
    )
  }

  return (
    <div
      className={cn('flex h-full gap-2', arrangement === 'rows' ? 'flex-col' : 'flex-row')}
      data-testid="stage-side"
      data-arrangement={arrangement}
    >
      {pane('older', olderFrame, newerFrame)}
      {pane('newer', newerFrame, olderFrame)}
    </div>
  )
}

function SingleSheet({
  mode,
  sides,
  page,
  stage,
  scale,
  divider: wanted,
  onDividerChange,
  regions,
  activeRegion,
  pannable,
  alignment,
  markPlace,
  findings,
}: StageProps & { stage: PageSize }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [divider, setDivider] = useState(wanted)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const overlay = mode === 'overlay'
  const width = stage.width * scale
  const height = stage.height * scale
  const olderName = t('compare.paneOlder', { name: shownName(sides.older.file) })
  const newerName = t('compare.paneNewer', { name: shownName(sides.newer.file) })
  const newerClip: CSSProperties = { clipPath: `inset(0 0 0 ${divider}%)` }

  const { older, newer } = sides
  const lone = findings?.lone
  const overlaid = useMemo(() => {
    const drawn = [older, newer].map(({ source, size }) => (source && size && hasPage(source.pageCount, page) ? { source, size } : null))
    return {
      source: overlaySource(drawn[0], drawn[1], alignment, lone),
      size: commonStage(drawn.flatMap((side) => (side ? [side.size] : []))),
    }
  }, [older.source, older.size, newer.source, newer.size, page, alignment, lone])

  const sheet = (key: 'older' | 'newer', label: string, clip?: CSSProperties): ReactNode => {
    const side = sides[key]
    if (!side.source || !side.size || !sourceHasPage(side, page)) return null
    const newerSize = sides.newer.size
    const laid =
      key === 'older' && newerSize
        ? alignedTransform(
            alignment,
            { width: side.size.width * scale, height: side.size.height * scale },
            { width: newerSize.width * scale, height: newerSize.height * scale },
          )
        : undefined
    return (
      <div className="absolute top-0 left-0" style={{ ...clip, ...laid }}>
        <PageCanvas
          source={side.source}
          page={page}
          size={side.size}
          scale={scale}
          label={label}
        />
      </div>
    )
  }

  const keepDividerInView = (): void => {
    const frame = frameRef.current?.getBoundingClientRect()
    const paper = trackRef.current?.getBoundingClientRect()
    if (!frame || !paper || paper.width <= frame.width) return setDivider(wanted)
    const at = paper.left + (paper.width * wanted) / 100
    const seen = Math.min(Math.max(at, frame.left + DIVIDER_MARGIN), frame.right - DIVIDER_MARGIN)
    setDivider(Math.abs(seen - at) > 0.5 ? percentAlong(seen, paper) : wanted)
  }
  useLayoutEffect(() => {
    if (!overlay) keepDividerInView()
  }, [overlay, scale, wanted])

  return (
    <div className="relative h-full">
    <div
      ref={frameRef}
      onScroll={overlay ? undefined : keepDividerInView}
      data-compare-frame=""
      className={cn(FRAME_CLASS, 'h-full', pannable && PAN_CLASS)}
      data-testid={overlay ? 'stage-overlay' : 'stage-swipe'}
    >
      <PaperSheet ref={trackRef} width={width} height={height}>
        {overlay ? (
          <div className="absolute top-0 left-0">
            <PageCanvas source={overlaid.source} page={page} size={overlaid.size ?? stage} scale={scale} label={`${olderName}, ${newerName}`} />
          </div>
        ) : (
          <>
            {sheet('older', olderName)}
            {sheet('newer', newerName, newerClip)}
          </>
        )}
        {sides.newer.size && (
          <>
            <RegionBoxes regions={regions} source={overlay ? overlaid.source : (newer.source ?? overlaid.source)} page={page} scale={scale} view={mode} size={drawnAt(sides.newer.size, scale)} activeRegion={activeRegion} findings={findings} />
            <FindingPlaces findings={findings} size={drawnAt(sides.newer.size, scale)} />
            {markPlace?.newer && (
              <MarkPlace box={markPlace.newer} size={drawnAt(sides.newer.size, scale)} label={markPlace.labels.newer} side="newer" />
            )}
          </>
        )}
        {!overlay && <SwipeDivider value={divider} onChange={onDividerChange} trackRef={trackRef} />}
      </PaperSheet>
    </div>
      {!overlay && divider > 2 && <SheetTag side="left" label={t('compare.olderLabel')} name={shownName(older.file)} />}
      {!overlay && divider < 98 && <SheetTag side="right" label={t('compare.newerLabel')} name={shownName(newer.file)} />}
    </div>
  )
}

type LoadStatus = SideState['status']

export function StageNotice({
  older,
  newer,
  olderName,
  newerName,
  onRetry,
  onTextCompare,
  hasTextCompare,
}: {
  older: LoadStatus
  newer: LoadStatus
  olderName: string
  newerName: string
  onRetry: () => void
  onTextCompare: () => void
  hasTextCompare: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const states = [older, newer]
  if (states.includes('not-comparable')) {
    return (
      <div className="flex h-full items-center justify-center p-6" data-testid="compare-not-comparable">
        <EmptyState
          icon={FileX2}
          title={t('compare.notComparableTitle')}
          description={t('compare.notComparableDescription')}
          className="max-w-md"
          action={
            <Button variant="secondary" data-compare-notice-action="" onClick={onTextCompare}>
              {t(hasTextCompare ? 'compare.openTextCompare' : 'compare.backToHistory')}
            </Button>
          }
        />
      </div>
    )
  }
  if (states.includes('failed')) {
    const title =
      older === 'failed' && newer === 'failed'
        ? t('compare.failedBoth')
        : t('compare.failedFile', { name: older === 'failed' ? olderName : newerName })
    return (
      <div className="flex h-full items-center justify-center p-6" data-testid="compare-failed">
        <EmptyState
          icon={AlertTriangle}
          tone="warning"
          title={title}
          description={t('compare.failedDescription')}
          className="max-w-md"
          action={
            <Button variant="secondary" data-compare-notice-action="" data-testid="compare-retry" onClick={onRetry}>
              <RotateCw aria-hidden />
              {t('compare.retry')}
            </Button>
          }
        />
      </div>
    )
  }
  return (
    <div className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm" data-testid="compare-loading">
      <Spinner size="sm" aria-hidden />
      {t('compare.loading')}
    </div>
  )
}
