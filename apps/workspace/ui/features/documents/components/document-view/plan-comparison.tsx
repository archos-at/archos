'use client'

import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { PlaceMarks, type PlaceMark } from '@/components/place-marks'
import { useSettled } from '@/components/place-marks/use-settled'
import { FloatingToolbar, ToolbarIconButton } from '@/components/ui/floating-toolbar'
import {
  drawComparisonOn,
  hoverChange,
  pointChange,
  takeComparisonOff,
  useComparedOnPlan,
  useLookedAtChange,
} from '@/features/chat/compared-on-plan'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isMinor, worthALook, type CompareRegion } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import type { PlanRevision } from '@/shared/cards/answer-places'
import { comparedOnPlan, type ComparedOnPlan } from '@/shared/cards/compared-on-plan'
import { useIsSheetOnItsWay } from '../../lib/sheet-flight'
import { useElementSize } from '../../hooks/use-element-size'
import { SwatchLabel } from '../revision-compare/compare-atoms'
import { overlaySource } from '../revision-compare/lib/overlay-source'
import { openPageSource } from '../revision-compare/lib/page-source'
import { changedInks, NEWER_INK, OLDER_INK, PAPER, rgbCss, SHEET_VEIL } from '../revision-compare/lib/tint'
import { type CompareFile, type PageSource, type SourceLoader } from '../revision-compare/types'
import { useInkUnder } from '../revision-compare/use-ink-under'
import { usePageSize, usePageSource } from '../revision-compare/use-page-sources'
import { REVISIONS_LOADING } from './plan-answer'
import type { PlanMarks } from './use-plan-marks'

/** The least share of the sheet a glide to a change keeps in view, so the change is seen in its room. */
const LEAST_VIEW = 0.5
const CUT_OUT_MARGIN = 0.004
const ARRIVAL_STEP_MS = 90
/** How long the whole sheet stands with its changes before it goes to the one that was pressed to open it. */
const OVERVIEW_MS = 80
/** By then the sheet is on its way to the change, and a sheet on its way keeps its words folded. */
const SET_OUT_MS = 640

const viewOf = ({ x, y, w, h }: CompareRegion): [number, number, number, number] => {
  const around = (from: number, length: number): [number, number] => {
    const side = Math.max(length, LEAST_VIEW)
    const start = Math.min(Math.max(from + length / 2 - side / 2, 0), 1 - Math.min(side, 1))
    return [start, start + Math.min(side, 1)]
  }
  const [x0, x1] = around(x, w)
  const [y0, y1] = around(y, h)
  return [x0, y0, x1, y1]
}

export function usePlanComparison(
  documentId: string,
  { enabled, visible, look, revision }: { enabled: boolean; visible: boolean; look: PlanMarks['look']; revision: PlanRevision | null | typeof REVISIONS_LOADING },
): ComparedOnPlan | null {
  const picked = useComparedOnPlan((state) => state.picked)
  const dismissed = useComparedOnPlan((state) => state.dismissed)
  const pointed = useComparedOnPlan((state) => state.pointed)
  const messages = useChatStore((state) => (enabled ? state.currentConversation?.messages : undefined))
  const found = useMemo(
    () => (messages && revision !== REVISIONS_LOADING ? comparedOnPlan(messages, documentId, picked, revision) : null),
    [messages, documentId, picked, revision],
  )
  const comparison = found && found.key !== dismissed ? found : null
  const shown = comparison?.key ?? null
  const isOnItsWay = useIsSheetOnItsWay(documentId)
  const cameByAir = useRef(false)
  const latest = useRef(comparison)
  useEffect(() => {
    latest.current = comparison
  })
  useEffect(() => (shown && visible ? drawComparisonOn(documentId, shown) : undefined), [documentId, shown, visible])
  useEffect(() => {
    const current = latest.current
    if (!current || (pointed?.comparison === current.key && !isOnItsWay)) return
    look({ page: current.page, x: 0.5, y: 0.5, box: [0, 0, 1, 1], fill: true }, `comparison:${current.key}`)
  }, [shown, look]) // eslint-disable-line react-hooks/exhaustive-deps -- only a comparison that arrives moves the sheet
  useEffect(() => {
    const current = latest.current
    if (isOnItsWay) cameByAir.current = true
    if (isOnItsWay || !current || pointed?.comparison !== current.key) return
    const change = current.changes.find(({ number }) => number === pointed.number)
    const box = change ? viewOf(change.region) : ([0, 0, 1, 1] as [number, number, number, number])
    const go = (): void => look({ page: current.page, x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, box, fill: true }, `change:${pointed.stamp}`)
    if (!cameByAir.current) return go()
    cameByAir.current = false
    if (!change) return
    const timer = window.setTimeout(go, OVERVIEW_MS)
    return () => window.clearTimeout(timer)
  }, [pointed, shown, look, isOnItsWay])
  return comparison
}

/** False from the flight of the sheet until it has set out for its change, so the words of that change open once, where it comes to rest. */
function useRestsAfterLanding(hasLanded: boolean): boolean {
  const [rests, setRests] = useState(hasLanded)
  useEffect(() => {
    if (!hasLanded) return setRests(false)
    const timer = window.setTimeout(() => setRests(true), SET_OUT_MS)
    return () => window.clearTimeout(timer)
  }, [hasLanded])
  return rests
}

function ChangedInk({ source, page, region, width, height, scale, order, shown, onDrawn }: {
  source: PageSource
  page: number
  region: CompareRegion
  width: number
  height: number
  scale: number
  order: number
  shown: boolean
  onDrawn: () => void
}): JSX.Element {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const [drawn, setDrawn] = useState(false)
  const told = useRef(onDrawn)
  told.current = onDrawn
  const left = Math.max(0, region.x - CUT_OUT_MARGIN)
  const top = Math.max(0, region.y - CUT_OUT_MARGIN)
  const right = Math.min(1, region.x + region.w + CUT_OUT_MARGIN)
  const bottom = Math.min(1, region.y + region.h + CUT_OUT_MARGIN)
  useEffect(() => {
    const target = canvas.current
    if (!target || width <= 0 || scale <= 0) return
    let cancelled = false
    const fresh = document.createElement('canvas')
    const render = source.render(page, fresh, {
      scale,
      pixelRatio: window.devicePixelRatio || 1,
      region: { x: left * width, y: top * height, width: (right - left) * width, height: (bottom - top) * height },
    })
    render.promise
      .then(() => {
        if (cancelled || fresh.width === 0) return
        target.width = fresh.width
        target.height = fresh.height
        target.getContext('2d')?.drawImage(fresh, 0, 0)
        setDrawn(true)
        told.current()
      })
      .catch(() => {})
      .finally(() => {
        fresh.width = 0
        fresh.height = 0
      })
    return () => {
      cancelled = true
      render.cancel()
    }
  }, [source, page, left, top, right, bottom, width, height, scale])
  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-testid="plan-change-ink"
      className={cn('duration-deliberate absolute transition-opacity ease-out motion-reduce:transition-none', !(drawn && shown) && 'opacity-0')}
      style={{
        left: `${left * 100}%`,
        top: `${top * 100}%`,
        width: `${(right - left) * 100}%`,
        height: `${(bottom - top) * 100}%`,
        transitionDelay: drawn && shown ? `${order * ARRIVAL_STEP_MS}ms` : undefined,
      }}
    />
  )
}

/** What a comparison found, on the newer sheet itself: the sheet steps back, what changed takes colour, and each change has its dot. */
export function PlanComparisonLayer({
  page,
  comparison,
  newer,
  inert = false,
  isNamedElsewhere = false,
  loadSource = openPageSource,
}: {
  page: number
  comparison: ComparedOnPlan | null
  newer: CompareFile
  inert?: boolean
  /** The change someone opened has its words in a bar over the plan, so its dot opens none. */
  isNamedElsewhere?: boolean
  loadSource?: SourceLoader
}): JSX.Element | null {
  if (!comparison || comparison.page !== page) return null
  return <ComparisonOnPage key={comparison.key} comparison={comparison} newer={newer} inert={inert} isNamedElsewhere={isNamedElsewhere} loadSource={loadSource} />
}

function ComparisonOnPage({ comparison, newer, inert, isNamedElsewhere, loadSource }: {
  comparison: ComparedOnPlan
  newer: CompareFile
  inert: boolean
  isNamedElsewhere: boolean
  loadSource: SourceLoader
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { key, page, alignment } = comparison
  const changes = useMemo(() => worthALook(comparison.changes, ({ region }) => region).worth, [comparison.changes])
  const root = useRef<HTMLDivElement | null>(null)
  const hasLanded = !useIsSheetOnItsWay(newer.id)
  const [hasInk, setHasInk] = useState(false)
  const hasColour = hasInk && hasLanded
  const size = useElementSize(root)
  const olderFile = useMemo<CompareFile>(() => ({ id: comparison.older.id, filename: comparison.older.name ?? newer.filename }), [comparison.older.id, comparison.older.name, newer.filename])
  const older = usePageSource(olderFile, loadSource)
  const now = usePageSource(newer, loadSource)
  const olderSource = older.status === 'ready' ? older.source : null
  const newerSource = now.status === 'ready' ? now.source : null
  const olderSize = usePageSize(olderSource, page)
  const newerSize = usePageSize(newerSource, page)
  const inks = useMemo(
    () =>
      olderSource && newerSource && olderSize && newerSize
        ? overlaySource({ source: olderSource, size: olderSize }, { source: newerSource, size: newerSize }, alignment, changedInks)
        : null,
    [olderSource, newerSource, olderSize, newerSize, alignment],
  )
  const width = useSettled(size.width)
  const scale = newerSize && width > 0 ? width / newerSize.width : 0
  const { ink, read } = useInkUnder(newerSource ?? NO_SOURCE, page, newerSize?.width ?? 0, key, newerSource !== null)
  const unreadable = now.status === 'failed' || now.status === 'not-comparable'
  const isAtRest = useRestsAfterLanding(hasLanded)
  const { pressed, hovered } = useLookedAtChange(key)
  const opened = pressed ?? hovered
  const marks: PlaceMark[] = changes.map(({ number, region }) => ({
    key: `${number}`,
    sign: number,
    words: isNamedElsewhere ? undefined : region.label,
    name: t('compare.changeTag', { number, label: region.label }),
    box: region,
    quiet: isMinor(region),
    active: isAtRest && opened === number,
    outlined: hovered === number,
    pressed: pressed === number,
    preview: (on: boolean) => hoverChange(key, number, on),
    press: () => pointChange(key, pressed === number ? null : number),
    data: { 'data-testid': 'plan-change', 'data-attr': 'plan-change', 'data-change': number },
  }))
  return (
    <div ref={root} data-testid="plan-comparison" className={cn('absolute inset-0', inert && '[&_*]:pointer-events-none!')}>
      <span
        aria-hidden
        className={cn('duration-deliberate pointer-events-none absolute inset-0 transition-opacity ease-out starting:opacity-0! motion-reduce:transition-none')}
        style={{ backgroundColor: rgbCss(PAPER), opacity: hasColour ? SHEET_VEIL : 0 }}
      />
      {inks && changes.map(({ number, region }, order) => (
        <ChangedInk key={number} source={inks} page={page} region={region} width={width} height={newerSize ? newerSize.height * scale : 0} scale={scale} order={order} shown={hasColour} onDrawn={() => setHasInk(true)} />
      ))}
      {size.width > 0 && <PlaceMarks marks={marks} size={size} ink={ink} ready={(hasColour || unreadable) && (read || unreadable)} />}
    </div>
  )
}

const NO_SOURCE: PageSource = {
  pageCount: 0,
  pageSize: () => Promise.reject(new Error('no source')),
  render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
  destroy: () => {},
}

/** Says what the colours on the plan mean and what it is compared with, and takes them off again. */
export function PlanComparisonLine({ comparison, narrow }: { comparison: ComparedOnPlan; narrow: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const older = comparison.older.name ?? t('compare.captionOlder')
  return (
    <FloatingToolbar className="pointer-events-auto max-w-full items-center pl-3 text-xs" data-testid="plan-comparison-line">
      {!narrow && <span className="text-foreground min-w-0 truncate font-medium">{t('compare.onPlanAgainst', { name: older })}</span>}
      <ul className={cn('flex shrink-0 items-center gap-3', !narrow && 'ml-3')} aria-label={t('compare.legendLabel')}>
        <SwatchLabel ink={NEWER_INK}>{t('compare.legendNewer')}</SwatchLabel>
        <SwatchLabel ink={OLDER_INK}>{t('compare.legendOlder')}</SwatchLabel>
      </ul>
      <ToolbarIconButton aria-label={t('compare.takeOffPlan')} title={t('compare.takeOffPlan')} data-attr="plan-comparison-off" onClick={() => takeComparisonOff(comparison.key)}>
        <X aria-hidden />
      </ToolbarIconButton>
    </FloatingToolbar>
  )
}

/** The changes one after the other where the list they are numbered in is out of sight: on a phone the plan covers the chat. */
export function PlanComparisonSteps({ comparison }: { comparison: ComparedOnPlan }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { key } = comparison
  const changes = worthALook(comparison.changes, ({ region }) => region).worth
  const { pressed } = useLookedAtChange(key)
  const at = changes.findIndex(({ number }) => number === pressed)
  const shown = changes[at]
  const step = (by: 1 | -1): void => pointChange(key, changes[at < 0 && by < 0 ? changes.length - 1 : at + by]?.number ?? null)
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <FloatingToolbar className="animate-in fade-in-0 slide-in-from-bottom-2 duration-base ease-entrance pointer-events-auto w-full max-w-md items-center motion-reduce:animate-none" data-testid="plan-comparison-steps">
        <ToolbarIconButton aria-label={t('compare.previousChange')} data-attr="plan-comparison-previous" onClick={() => step(-1)}>
          <ChevronLeft aria-hidden />
        </ToolbarIconButton>
        <button
          type="button"
          data-attr="plan-comparison-overview"
          onClick={() => pointChange(key, null)}
          className={cn('flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-control text-center', FOCUS_RING_INSET)}
        >
          <span aria-live="polite" className="text-foreground w-full truncate text-sm font-medium">
            {shown ? shown.region.label : t('compare.changesFound', { count: changes.length })}
          </span>
          {shown && <span className="text-muted-foreground text-xs tabular-nums">{t('compare.changeOf', { number: at + 1, count: changes.length })}</span>}
        </button>
        <ToolbarIconButton aria-label={t('compare.nextChange')} data-attr="plan-comparison-next" onClick={() => step(1)}>
          <ChevronRight aria-hidden />
        </ToolbarIconButton>
      </FloatingToolbar>
    </div>
  )
}
