'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type RefObject } from 'react'
import { useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { askFrameOn, dropAskFrame, regionOf, useAskFrame, type FramedRegion } from '@/features/chat/ask-frame'
import { askedAreaShown, dropAskedArea, useAskedArea } from '@/features/chat/asked-area'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { capturePosthog } from '@/lib/analytics/posthog'
import { cn } from '@/lib/utils'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import type { DocumentReview } from '../../hooks/use-document-review'
import { box, onPage, pointIn } from '../../lib/review-overlay-geometry'
import { REVISIONS_LOADING, type PlanAnswerOptions } from './plan-answer'
import type { ViewLayout } from './view-layout'

export const MIN_FRAME = 0.012

const PRESSES = 'button, a, input, textarea, select, [role="button"], [role="dialog"], [data-zoom-tap="off"]'

const NEUTRAL_FRAME: CSSProperties = { backgroundColor: 'color-mix(in oklch, var(--paper-ink) 6%, transparent)' }

export type FrameOutcome = 'asked' | 'annotated' | 'abandoned'
export type FrameStart = 'drag' | 'word'

export interface PlanFrame {
  enabled: boolean
  offered: FramedRegion | null
  held: FramedRegion | null
  asked: FramedRegion | null
  canAsk: boolean
  askRefusal: string | null
  canAnnotate: boolean
  offer: (region: FramedRegion) => void
  ask: (region: FramedRegion, started?: FrameStart) => void
  annotate: (region: FramedRegion) => void
  drawnWithWord: (outcome: Exclude<FrameOutcome, 'abandoned'>, region: FramedRegion) => void
  stepBack: () => boolean
  dropHeld: () => boolean
  frameKey: (key: string) => boolean
}

export function useAskedAreaShown(
  documentId: string,
  { besideChat, answer, revision }: { besideChat: boolean; answer: AnswerOnPlan | null; revision: PlanAnswerOptions['revision'] }
): FramedRegion | null {
  const area = useAskedArea((state) => (besideChat && state.area?.documentId === documentId ? state.area : null))
  const picked = useAnswerOnPlan((state) => state.picked)
  const messages = useChatStore((state) => (area ? state.currentConversation?.messages : undefined))
  if (!area || !messages || revision === REVISIONS_LOADING) return null
  return askedAreaShown(area, { messages, answer: answer?.messageId ?? null, picked, revision })
}

export function usePlanFrame({
  documentId,
  review,
  interactive,
  canAsk,
  askRefusal = null,
  asked,
  layout,
  onAsk,
}: {
  documentId: string
  review: Pick<DocumentReview, 'tool' | 'draft' | 'canAnnotate' | 'setDraft' | 'setTool'>
  interactive: boolean
  canAsk: boolean
  askRefusal?: string | null
  asked: FramedRegion | null
  layout: Pick<ViewLayout, 'placement' | 'device'>
  onAsk: (region: FramedRegion) => void
}): PlanFrame {
  const [offered, setOffered] = useState<FramedRegion | null>(null)
  const held = useAskFrame((state) => (state.frame?.documentId === documentId ? regionOf(state.frame) : null))
  const offeredAt = useRef(0)
  const canAnnotate = review.canAnnotate

  const record = useCallback(
    (outcome: FrameOutcome, region: FramedRegion, started: FrameStart) =>
      capturePosthog('document_frame_drawn', {
        outcome,
        started,
        ...(started === 'drag' ? { waited_ms: Math.max(0, Math.round(performance.now() - offeredAt.current)) } : {}),
        document_id: documentId,
        page: region.page,
        share: Math.round(region.w * region.h * 1000) / 1000,
        placement: layout.placement,
        device: layout.device,
      }),
    [documentId, layout.placement, layout.device]
  )
  const standing = useRef<{ region: FramedRegion; record: typeof record } | null>(null)
  useEffect(() => {
    standing.current = offered ? { region: offered, record } : null
  })
  useEffect(
    () => () => {
      const left = standing.current
      if (left) left.record('abandoned', left.region, 'drag')
      standing.current = null
      setOffered(null)
    },
    [documentId]
  )

  const enabled = interactive && review.tool === 'select' && !review.draft && (canAsk || canAnnotate)
  const shown = enabled ? offered : null
  useEffect(() => {
    if (enabled || !offered) return
    record('abandoned', offered, 'drag')
    setOffered(null)
  }, [enabled, offered, record])

  const offer = useCallback(
    (region: FramedRegion) => {
      if (offered) record('abandoned', offered, 'drag')
      dropAskedArea()
      offeredAt.current = performance.now()
      setOffered(region)
    },
    [offered, record]
  )
  const { setDraft, setTool } = review
  const askInHand = review.tool === 'ask'
  useEffect(() => {
    if (askRefusal && askInHand) setTool('select')
  }, [askRefusal, askInHand, setTool])
  const ask = useCallback(
    (region: FramedRegion, started: FrameStart = 'drag') => {
      setOffered(null)
      setTool('select')
      if (askRefusal) return
      record('asked', region, started)
      onAsk(region)
    },
    [askRefusal, onAsk, record, setTool]
  )
  const annotate = useCallback(
    (region: FramedRegion) => {
      record('annotated', region, 'drag')
      setOffered(null)
      setDraft({ page: region.page, shape: 'region', x: region.x, y: region.y, w: region.w, h: region.h })
    },
    [record, setDraft]
  )
  const drawnWithWord = useCallback(
    (outcome: Exclude<FrameOutcome, 'abandoned'>, region: FramedRegion) => {
      dropAskedArea()
      record(outcome, region, 'word')
    },
    [record]
  )
  const stepBack = useCallback((): boolean => {
    if (!shown) return false
    record('abandoned', shown, 'drag')
    setOffered(null)
    return true
  }, [record, shown])
  const dropHeld = useCallback((): boolean => {
    if (askFrameOn(documentId)) {
      dropAskFrame(documentId)
      return true
    }
    return asked !== null && dropAskedArea(documentId)
  }, [asked, documentId])
  const frameKey = useCallback(
    (key: string): boolean => {
      if (key !== 'Enter' || !shown) return false
      if (canAsk && !askRefusal) ask(shown)
      else if (canAnnotate) annotate(shown)
      else return false
      return true
    },
    [annotate, ask, askRefusal, canAnnotate, canAsk, shown]
  )

  return {
    enabled,
    offered: shown,
    held,
    asked,
    canAsk,
    askRefusal,
    canAnnotate,
    offer,
    ask,
    annotate,
    drawnWithWord,
    stepBack,
    dropHeld,
    frameKey,
  }
}

interface Drag {
  x0: number
  y0: number
  x1: number
  y1: number
}

const spanOf = ({ x0, y0, x1, y1 }: Drag) => ({
  x: Math.min(x0, x1),
  y: Math.min(y0, y1),
  w: onPage(Math.abs(x1 - x0)),
  h: onPage(Math.abs(y1 - y0)),
})

function usePaperDrag(
  layer: RefObject<HTMLDivElement | null>,
  { page, enabled, overText, onFramed }: { page: number; enabled: boolean; overText: boolean; onFramed: (region: FramedRegion) => void }
): Drag | null {
  const [drag, setDrag] = useState<Drag | null>(null)
  const framed = useRef(onFramed)
  useEffect(() => {
    framed.current = onFramed
  })
  useEffect(() => {
    const surface = layer.current
    const sheet = surface?.parentElement?.parentElement
    if (!enabled || !surface || !sheet) return
    let release: (() => void) | null = null
    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.defaultPrevented) return
      const target = event.target
      if (!(target instanceof Element)) return
      const pressable = target.closest(PRESSES)
      if (pressable && sheet.contains(pressable) && !pressable.hasAttribute('data-frame-through')) return
      if (overText && target.closest('[data-testid="pdf-text-layer"] span')) return
      const start = pointIn(surface, event)
      if (!start) return
      event.preventDefault()
      let current: Drag = { x0: start.x, y0: start.y, x1: start.x, y1: start.y }
      const move = (next: PointerEvent) => {
        const point = pointIn(surface, next)
        if (!point) return
        current = { ...current, x1: point.x, y1: point.y }
        setDrag(current)
      }
      const end = (last: PointerEvent) => {
        release?.()
        setDrag(null)
        if (last.type === 'pointercancel') return
        const span = spanOf(current)
        if (span.w >= MIN_FRAME && span.h >= MIN_FRAME) framed.current({ page, ...span })
      }
      release = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        release = null
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }
    sheet.addEventListener('pointerdown', down)
    return () => {
      sheet.removeEventListener('pointerdown', down)
      release?.()
      setDrag(null)
    }
  }, [layer, enabled, overText, page])
  return drag
}

function KeptFrame({ region, label, testId }: { region: FramedRegion; label: string; testId: string }): JSX.Element {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-testid={testId}
      className="border-paper-ink absolute z-20 rounded-[3px] border-2 border-dashed"
      style={{ ...box(region.x, region.y, region.w, region.h), ...NEUTRAL_FRAME }}
    />
  )
}

export function PlanFrameLayer({ page, frame, drawing }: { page: number; frame: PlanFrame; drawing: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  const layer = useRef<HTMLDivElement | null>(null)
  const drag = usePaperDrag(layer, { page, enabled: frame.enabled, overText: !drawing, onFramed: frame.offer })
  const sheet = useSheetSize(layer)
  const held = frame.held?.page === page ? frame.held : null
  const asked = frame.asked?.page === page ? frame.asked : null
  const offered = frame.offered?.page === page ? frame.offered : null
  const shown = drag ? spanOf(drag) : offered
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0" data-testid={`plan-frame-layer-${page}`}>
      {shown && (
        <span
          aria-hidden
          data-testid={drag ? 'plan-frame-drawing' : 'plan-frame'}
          className="border-paper-ink absolute z-20 rounded-[3px] border-[1.5px] border-dashed"
          style={{ ...box(shown.x, shown.y, shown.w, shown.h), ...NEUTRAL_FRAME }}
        />
      )}
      {offered && !drag && <FrameOffer region={offered} frame={frame} sheet={sheet} />}
      {held && !shown && <KeptFrame region={held} label={t('preview.frame.held')} testId="plan-frame-held" />}
      {asked && !shown && <KeptFrame region={asked} label={t('preview.frame.asked')} testId="plan-frame-asked" />}
    </div>
  )
}

interface Size {
  width: number
  height: number
}

function useSheetSize(layer: RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = layer.current
    if (!node) return
    const measure = () => {
      const width = node.offsetWidth
      const height = node.offsetHeight
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [layer])
  return size
}

const GAP = 8

export function offerSpot(region: FramedRegion, sheet: Size, pill: Size): { left: number; top: number } {
  const centre = (region.x + region.w / 2) * sheet.width
  const left = Math.min(Math.max(0, centre - pill.width / 2), Math.max(0, sheet.width - pill.width))
  const top = region.y * sheet.height
  const bottom = (region.y + region.h) * sheet.height
  if (sheet.height - bottom >= pill.height + GAP) return pixels(left, bottom + GAP)
  if (top >= pill.height + GAP) return pixels(left, top - pill.height - GAP)
  return pixels(left, Math.max(0, bottom - pill.height - GAP))
}

function pixels(left: number, top: number): { left: number; top: number } {
  return { left: Math.round(left), top: Math.round(top) }
}

const WELL = '[data-testid="file-preview-well"]'

function FrameOffer({ region, frame, sheet }: { region: FramedRegion; frame: PlanFrame; sheet: Size }): JSX.Element {
  const t = useTranslations(filesCopy)
  const group = useRef<HTMLDivElement | null>(null)
  const first = useRef<HTMLButtonElement | null>(null)
  const [pill, setPill] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = group.current
    if (!node) return
    setPill((current) =>
      current.width === node.offsetWidth && current.height === node.offsetHeight
        ? current
        : { width: node.offsetWidth, height: node.offsetHeight }
    )
  }, [frame.canAsk, frame.askRefusal, frame.canAnnotate])
  useEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [region])
  useLayoutEffect(() => {
    const node = group.current
    const well = node?.closest<HTMLElement>(WELL) ?? null
    return () => {
      if (!node?.contains(document.activeElement)) return
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) well?.focus({ preventScroll: true })
      })
    }
  }, [])
  const spot = offerSpot(region, sheet, pill)
  const word =
    'text-paper-ink-foreground/85 hover:text-paper-ink-foreground focus-visible:text-paper-ink-foreground underline-offset-2 hover:underline focus-visible:underline px-2.5 py-1.5 font-medium outline-none pointer-coarse:min-h-11'
  return (
    <div
      ref={group}
      role="group"
      aria-label={t('preview.frame.label', { page: region.page })}
      data-testid="plan-frame-offer"
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.stopPropagation()
      }}
      className="bg-paper-ink text-paper-ink-foreground pointer-events-auto absolute z-40 flex overflow-hidden rounded-control text-xs whitespace-nowrap shadow-md"
      style={{ left: spot.left, top: spot.top }}
    >
      {frame.canAsk && frame.askRefusal && (
        <span role="status" data-testid="plan-frame-ask-refused" className="text-paper-ink-foreground/85 px-2.5 py-1.5">
          {frame.askRefusal}
        </span>
      )}
      {frame.canAsk && !frame.askRefusal && (
        <button
          ref={first}
          type="button"
          data-testid="plan-frame-ask"
          data-attr="plan-frame-ask"
          className={word}
          onClick={() => frame.ask(region)}
        >
          {t('preview.frame.ask')}
        </button>
      )}
      {frame.canAnnotate && (
        <button
          ref={frame.canAsk && !frame.askRefusal ? undefined : first}
          type="button"
          data-testid="plan-frame-annotate"
          data-attr="plan-frame-annotate"
          className={cn(word, frame.canAsk && 'border-paper-ink-foreground/25 border-l')}
          onClick={() => frame.annotate(region)}
        >
          {t('preview.frame.annotate')}
        </button>
      )}
    </div>
  )
}
