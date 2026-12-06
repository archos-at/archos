'use client'

import type { CSSProperties, JSX, ReactNode } from 'react'
import { useRef } from 'react'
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
import { SwipeDivider } from './swipe-divider'
import { distinguishingTailLength } from '@/lib/text/middle-truncate'
import { hasPage, type PaneDirection } from './lib/pages'
import type { NumberedRegion } from './lib/regions'
import { NEWER_INK, OLDER_INK } from './lib/tint'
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
  opacity: number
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
  if (!alignment || older.width <= 0 || older.height <= 0) return undefined
  const [a, b, c, d, e, f] = alignment
  const values = [
    (a * newer.width) / older.width,
    (b * newer.height) / older.width,
    (c * newer.width) / older.height,
    (d * newer.height) / older.height,
    e * newer.width,
    f * newer.height,
  ]
  if (values.every((value, index) => Math.abs(value - [1, 0, 0, 1, 0, 0][index]) < 1e-4)) return undefined
  return { transform: `matrix(${values.map((value) => value.toFixed(6)).join(',')})`, transformOrigin: '0 0' }
}


const drawnAt = (size: PageSize, scale: number): PageSize => ({ width: size.width * scale, height: size.height * scale })

const FRAME_CLASS = 'bg-surface-sunken flex min-h-0 overflow-auto p-2 touch-pan-x touch-pan-y'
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

function SideBySide({ sides, page, stage, scale, regions, activeRegion, pannable, markPlace, findings, arrangement = 'columns' }: StageProps & { stage: PageSize }): JSX.Element {
  const t = useTranslations(filesCopy)
  const olderFrame = useRef<HTMLDivElement | null>(null)
  const newerFrame = useRef<HTMLDivElement | null>(null)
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
              {key === 'newer' && <RegionBoxes regions={regions} size={drawnAt(side.size, scale)} activeRegion={activeRegion} />}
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
  opacity,
  divider,
  onDividerChange,
  regions,
  activeRegion,
  pannable,
  alignment,
  markPlace,
  findings,
}: StageProps & { stage: PageSize }): JSX.Element {
  const t = useTranslations(filesCopy)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const overlay = mode === 'overlay'
  const width = stage.width * scale
  const height = stage.height * scale
  const olderName = t('compare.paneOlder', { name: shownName(sides.older.file) })
  const newerName = t('compare.paneNewer', { name: shownName(sides.newer.file) })
  const olderClip: CSSProperties = { clipPath: `inset(0 ${100 - divider}% 0 0)` }
  const newerClip: CSSProperties = { clipPath: `inset(0 0 0 ${divider}%)` }

  const sheet = (key: 'older' | 'newer', label: string, extra?: { className?: string; style?: CSSProperties }): ReactNode => {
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
      <div className={cn('absolute top-0 left-0', extra?.className)} style={{ ...extra?.style, ...laid }}>
        <PageCanvas
          source={side.source}
          page={page}
          size={side.size}
          scale={scale}
          ink={overlay ? (key === 'older' ? OLDER_INK : NEWER_INK) : undefined}
          label={label}
        />
      </div>
    )
  }

  return (
    <div
      data-compare-frame=""
      className={cn(FRAME_CLASS, 'h-full', pannable && PAN_CLASS)}
      data-testid={overlay ? 'stage-overlay' : 'stage-swipe'}
    >
      {/* `isolate` plus a white ground (PaperSheet): multiply needs paper to multiply against, in dark mode too. */}
      <PaperSheet ref={trackRef} width={width} height={height}>
        {sheet('older', olderName)}
        {overlay
          ? sheet('newer', newerName, { className: 'mix-blend-multiply', style: { opacity: opacity / 100 } })
          : sheet('newer', newerName, { style: newerClip })}
        {!overlay && (
          <>
            <div className="pointer-events-none absolute inset-0" style={olderClip}>
              <SheetTag side="left" label={t('compare.olderLabel')} name={shownName(sides.older.file)} tail={tails(sides).older} />
            </div>
            <div className="pointer-events-none absolute inset-0" style={newerClip}>
              <SheetTag side="right" label={t('compare.newerLabel')} name={shownName(sides.newer.file)} tail={tails(sides).newer} />
            </div>
          </>
        )}
        {sides.newer.size && (
          <>
            <RegionBoxes regions={regions} size={drawnAt(sides.newer.size, scale)} activeRegion={activeRegion} dashed={overlay} />
            <FindingPlaces findings={findings} size={drawnAt(sides.newer.size, scale)} />
            {markPlace?.newer && (
              <MarkPlace box={markPlace.newer} size={drawnAt(sides.newer.size, scale)} label={markPlace.labels.newer} side="newer" />
            )}
          </>
        )}
        {!overlay && <SwipeDivider value={divider} onChange={onDividerChange} trackRef={trackRef} />}
      </PaperSheet>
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
