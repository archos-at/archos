'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type JSX, type RefObject } from 'react'
import { askFrameOn, dropAskFrame, useAskFrame, type FramedRegion } from '@/features/chat/ask-frame'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { capturePosthog } from '@/lib/analytics/posthog'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../hooks/use-document-review'
import { at, box, onPage, pointIn } from '../../lib/review-overlay-geometry'
import type { ViewLayout } from './view-layout'

export const MIN_FRAME = 0.012

const PRESSES = 'button, a, input, textarea, select, [role="button"], [role="dialog"]'

const NEUTRAL_FRAME: CSSProperties = { backgroundColor: 'color-mix(in oklch, var(--paper-ink) 6%, transparent)' }

type FrameOutcome = 'ask' | 'annotate' | 'abandoned'

export interface PlanFrame {
  enabled: boolean
  offered: FramedRegion | null
  canAsk: boolean
  canAnnotate: boolean
  offer: (region: FramedRegion) => void
  ask: (region: FramedRegion) => void
  annotate: (region: FramedRegion) => void
  stepBack: () => boolean
  frameKey: (key: string) => boolean
}

export function usePlanFrame({
  documentId,
  review,
  interactive,
  canAsk,
  layout,
  onAsk,
}: {
  documentId: string
  review: Pick<DocumentReview, 'tool' | 'draft' | 'canAnnotate' | 'setDraft' | 'setTool'>
  interactive: boolean
  canAsk: boolean
  layout: Pick<ViewLayout, 'placement' | 'device'>
  onAsk: (region: FramedRegion) => void
}): PlanFrame {
  const [offered, setOffered] = useState<FramedRegion | null>(null)
  const canAnnotate = review.canAnnotate
  useEffect(() => {
    setOffered(null)
  }, [documentId])

  const record = useCallback(
    (outcome: FrameOutcome, region: FramedRegion) =>
      capturePosthog('document_frame_drawn', {
        outcome,
        document_id: documentId,
        page: region.page,
        share: Math.round(region.w * region.h * 1000) / 1000,
        placement: layout.placement,
        device: layout.device,
      }),
    [documentId, layout.placement, layout.device]
  )

  const offer = useCallback(
    (region: FramedRegion) => {
      if (offered) record('abandoned', offered)
      setOffered(region)
    },
    [offered, record]
  )
  const { setDraft, setTool } = review
  const ask = useCallback(
    (region: FramedRegion) => {
      record('ask', region)
      setOffered(null)
      setTool('select')
      onAsk(region)
    },
    [onAsk, record, setTool]
  )
  const annotate = useCallback(
    (region: FramedRegion) => {
      record('annotate', region)
      setOffered(null)
      setDraft({ page: region.page, shape: 'region', x: region.x, y: region.y, w: region.w, h: region.h })
    },
    [record, setDraft]
  )
  const stepBack = useCallback((): boolean => {
    if (offered) {
      record('abandoned', offered)
      setOffered(null)
      return true
    }
    if (!askFrameOn(documentId)) return false
    dropAskFrame(documentId)
    return true
  }, [documentId, offered, record])
  const frameKey = useCallback(
    (key: string): boolean => {
      if (key !== 'Enter' || !offered) return false
      if (canAsk) ask(offered)
      else annotate(offered)
      return true
    },
    [annotate, ask, canAsk, offered]
  )

  const enabled = interactive && review.tool === 'select' && !review.draft && (canAsk || canAnnotate)
  return { enabled, offered: enabled ? offered : null, canAsk, canAnnotate, offer, ask, annotate, stepBack, frameKey }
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
      if (!(target instanceof Element) || target.closest(PRESSES)) return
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
    }
  }, [layer, enabled, overText, page])
  return drag
}

export function PlanFrameLayer({
  page,
  frame,
  documentId,
  drawing,
}: {
  page: number
  frame: PlanFrame
  documentId: string
  drawing: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const layer = useRef<HTMLDivElement | null>(null)
  const drag = usePaperDrag(layer, { page, enabled: frame.enabled, overText: !drawing, onFramed: frame.offer })
  const asked = useAskFrame((state) =>
    state.frame?.documentId === documentId && state.frame.region.page === page ? state.frame.region : null
  )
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
      {offered && !drag && <FrameOffer region={offered} frame={frame} />}
      {asked && !shown && (
        <span
          role="img"
          aria-label={t('preview.frame.asked')}
          title={t('preview.frame.asked')}
          data-testid="plan-frame-asked"
          className="border-paper-ink absolute z-20 rounded-[3px] border-2 border-dashed"
          style={{ ...box(asked.x, asked.y, asked.w, asked.h), ...NEUTRAL_FRAME }}
        />
      )}
    </div>
  )
}

const LOW_EDGE = 0.86

function FrameOffer({ region, frame }: { region: FramedRegion; frame: PlanFrame }): JSX.Element {
  const t = useTranslations(filesCopy)
  const first = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [region])
  const above = region.y + region.h > LOW_EDGE
  const word =
    'text-paper-ink-foreground/85 hover:text-paper-ink-foreground focus-visible:text-paper-ink-foreground underline-offset-2 hover:underline focus-visible:underline px-2.5 py-1.5 font-medium outline-none pointer-coarse:min-h-11'
  return (
    <div
      role="group"
      aria-label={t('preview.frame.label', { page: region.page })}
      data-testid="plan-frame-offer"
      className="bg-paper-ink text-paper-ink-foreground pointer-events-auto absolute z-40 flex overflow-hidden rounded-control text-xs whitespace-nowrap shadow-md"
      style={{
        ...at(region.x + region.w / 2, above ? region.y : region.y + region.h),
        transform: above ? 'translate(-50%, calc(-100% - 8px))' : 'translate(-50%, 8px)',
      }}
    >
      {frame.canAsk && (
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
          ref={frame.canAsk ? undefined : first}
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
