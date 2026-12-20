'use client'

import { useEffect, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Crosshair } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ReviewDraft, ReviewTool } from '../../../hooks/use-document-review'
import { at, box, onPage } from '../../../lib/review-overlay-geometry'

export const MIN_REGION = 0.012

export function KeyboardAim({
  page,
  tool,
  startY,
  onSet,
}: {
  page: number
  tool: Exclude<ReviewTool, 'select'>
  startY: number
  onSet: (draft: ReviewDraft) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const surface = useRef<HTMLDivElement | null>(null)
  const marker = useRef<HTMLSpanElement | null>(null)
  const [point, setPoint] = useState({ x: 0.5, y: onPage(startY) })
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => surface.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    marker.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [point])
  const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const direction = STEPS[event.key]
    if (direction) {
      event.preventDefault()
      event.stopPropagation()
      const step = event.shiftKey ? 0.05 : 0.01
      setPoint((current) => ({ x: onPage(current.x + direction[0] * step), y: onPage(current.y + direction[1] * step) }))
      return
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (tool === 'point') {
      onSet({ page, shape: 'point', x: point.x, y: point.y, w: null, h: null })
      return
    }
    if (!anchor) {
      setAnchor(point)
      return
    }
    const w = onPage(Math.abs(point.x - anchor.x))
    const h = onPage(Math.abs(point.y - anchor.y))
    onSet(
      w < MIN_REGION || h < MIN_REGION
        ? { page, shape: 'point', x: anchor.x, y: anchor.y, w: null, h: null }
        : { page, shape: 'region', x: Math.min(anchor.x, point.x), y: Math.min(anchor.y, point.y), w, h }
    )
  }
  const percent = (value: number) => Math.round(value * 100)
  return (
    <div
      ref={surface}
      role="application"
      tabIndex={-1}
      aria-label={t(`review.aim.label.${tool}`)}
      aria-describedby={`review-aim-where-${page}`}
      data-testid="review-aim"
      data-anchored={anchor ? true : undefined}
      onKeyDown={onKeyDown}
      className="focus-visible:ring-ring/60 pointer-events-none absolute inset-0 z-30 rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-inset"
    >
      {anchor && (
        <span
          aria-hidden
          data-testid="review-aim-box"
          className="border-paper-ink absolute rounded-[2px] border-2 border-dashed"
          style={{
            ...box(Math.min(anchor.x, point.x), Math.min(anchor.y, point.y), Math.abs(point.x - anchor.x), Math.abs(point.y - anchor.y)),
            backgroundColor: 'color-mix(in oklch, var(--paper-ink) 6%, transparent)',
          }}
        />
      )}
      <span
        ref={marker}
        aria-hidden
        data-testid="review-aim-cross"
        className="text-paper-ink absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-current bg-paper-ink-foreground/40"
        style={at(point.x, point.y)}
      >
        <Crosshair className="size-5" strokeWidth={2.25} />
      </span>
      <span id={`review-aim-where-${page}`} className="sr-only" aria-live="polite">
        {anchor
          ? t('review.aim.box', {
              w: percent(Math.abs(point.x - anchor.x)),
              h: percent(Math.abs(point.y - anchor.y)),
            })
          : t('review.aim.where', { page, x: percent(point.x), y: percent(point.y) })}
      </span>
    </div>
  )
}
