'use client'

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import { MARK_INK, NEWER_INK, OLDER_INK, rgbCss } from '@/features/documents/revision-inks'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { PlaceDot } from '@/components/ui/place-dot'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import { OnSheet, share, SHEET_GLIDE, SheetStage } from '../host/sheet-stage'
import type { Zoom } from '../host/zoom'
import { olderTransform, type ComparedPage } from './compare-result'

export type CompareMode = 'swipe' | 'overlay'
export interface Sheets {
  older: string
  newer: string
}

const MARK = rgbCss(MARK_INK)
const KEY_STEP = 0.05
const WIPE_AFTER_MS = 350
const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP, Home: -1, End: 1 }

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

interface PlanStageProps {
  sheets: Sheets
  compared: ComparedPage
  mode: CompareMode
  picked: CompareRegion | null
  zoom: Zoom
  onZoom: (zoom: Zoom) => void
  onPick: (region: CompareRegion | null) => void
}

export function PlanStage({ sheets, compared, mode, picked, zoom, onZoom, onPick }: PlanStageProps) {
  const t = useTranslations(mcpAppsCopy)
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [divider, setDivider] = useState(1)
  const [held, setHeld] = useState(false)
  const overlay = mode === 'overlay'

  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const wipe = setTimeout(() => setDivider(0.5), WIPE_AFTER_MS)
    return () => clearTimeout(wipe)
  }, [])

  const showsOlderTo = (zoom.x + divider) / zoom.scale
  return (
    <SheetStage
      frame={frame}
      zoom={zoom}
      onZoom={onZoom}
      testId="plan-stage"
      over={
        <>
          {compared.changes.map((change, index) => (
            <OnSheet key={index} x={change.x + change.w} y={change.y} zoom={zoom}>
              <button
                type="button"
                tabIndex={-1}
                title={change.label}
                aria-label={String(index + 1)}
                data-testid="plan-stage-change"
                onClick={() => onPick(picked === change ? null : change)}
                className="touch-target pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
              >
                <PlaceDot mark={index + 1} onPlan active={picked === change} className="shadow-sm" />
              </button>
            </OnSheet>
          ))}
          {!overlay && <Divider frame={frame} at={divider} held={held} onHold={setHeld} onMove={setDivider} />}
        </>
      }
    >
      <Sheet src={sheets.newer} alt={t('planCompare.newerSheet', { name: compared.newerName })} ink={overlay ? rgbCss(NEWER_INK) : null} />
      <div
        className={cn('absolute inset-0 overflow-hidden', overlay ? 'mix-blend-multiply' : 'bg-white', !held && 'transition-[clip-path] duration-deliberate ease-move group-data-held/stage:transition-none motion-reduce:transition-none')}
        style={{ clipPath: `inset(0 ${overlay ? 0 : share(1 - showsOlderTo)} 0 0)` }}
      >
        <div className="absolute inset-0 origin-top-left" style={{ transform: olderTransform(compared.alignment, size.width, size.height) }}>
          <Sheet src={sheets.older} alt={t('planCompare.olderSheet', { name: compared.olderName })} ink={overlay ? rgbCss(OLDER_INK) : null} filled />
        </div>
      </div>
      {compared.changes.map((change, index) => (
        <span
          key={index}
          aria-hidden
          className={cn('rounded-inline pointer-events-none absolute transition-opacity duration-quick', picked && picked !== change && 'opacity-30')}
          style={{
            left: share(change.x),
            top: share(change.y),
            width: share(change.w),
            height: share(change.h),
            outline: `${(picked === change ? 2 : 1.25) / zoom.scale}px solid ${MARK}`,
            outlineOffset: `${3 / zoom.scale}px`,
            background: picked === change ? 'none' : `color-mix(in srgb, ${MARK} 8%, transparent)`,
          }}
        />
      ))}
    </SheetStage>
  )
}

interface DividerProps {
  frame: RefObject<HTMLDivElement | null>
  at: number
  held: boolean
  onHold: (held: boolean) => void
  onMove: (to: (at: number) => number) => void
}

function Divider({ frame, at, held, onHold, onMove }: DividerProps) {
  const t = useTranslations(mcpAppsCopy)
  const grab = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    onHold(true)
  }
  const drag = ({ clientX }: PointerEvent<HTMLElement>) => {
    const box = frame.current?.getBoundingClientRect()
    if (held && box) onMove(() => clamp((clientX - box.left) / box.width))
  }
  const turn = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    if (step === undefined) return
    event.preventDefault()
    onMove((from) => clamp(from + step))
  }
  const percent = Math.round(at * 100)
  return (
    <div className={cn('pointer-events-none absolute inset-0', !held && SHEET_GLIDE)} style={{ transform: `translateX(${share(at)})` }}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={t('planCompare.divider')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={t('planCompare.dividerAt', { share: percent })}
        data-testid="plan-stage-divider"
        onKeyDown={turn}
        onPointerDown={grab}
        onPointerMove={drag}
        onPointerUp={() => onHold(false)}
        onPointerCancel={() => onHold(false)}
        className="group pointer-events-auto absolute inset-y-0 -left-5 flex w-10 cursor-ew-resize touch-none items-center justify-center outline-none!"
      >
        <span className="bg-paper-ink absolute inset-y-0 w-px" />
        <span className="bg-paper-ink text-paper-ink-foreground group-focus-visible:ring-ring relative flex size-9 items-center justify-center rounded-full shadow-md transition-transform duration-quick group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-offset-2 group-active:scale-95 motion-reduce:transition-none">
          <ChevronsLeftRight aria-hidden className="size-4" />
        </span>
      </div>
    </div>
  )
}

function Sheet({ src, alt, ink, filled = false }: { src: string; alt: string; ink: string | null; filled?: boolean }) {
  return (
    <div className={cn('relative isolate', filled && 'size-full')}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL in a host's frame; there is no image optimizer there */}
      <img src={src} alt={alt} draggable={false} className={filled ? 'block size-full' : 'block h-auto w-full'} />
      {ink && <div aria-hidden className="absolute inset-0" style={{ background: ink, mixBlendMode: 'lighten' }} />}
    </div>
  )
}

/** Which side of the divider is which version, over the sheet so nothing drawn is covered. */
export function VersionNames({ compared, mode }: { compared: ComparedPage; mode: CompareMode }) {
  return (
    <div className="grid grid-cols-2 gap-4 text-xs" data-testid="plan-compare-names">
      <VersionName ink={mode === 'overlay' ? OLDER_INK : null}>{compared.olderName}</VersionName>
      <VersionName ink={mode === 'overlay' ? NEWER_INK : null} newer>
        {compared.newerName}
      </VersionName>
    </div>
  )
}

function VersionName({ ink, newer = false, children }: { ink: Parameters<typeof rgbCss>[0] | null; newer?: boolean; children: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', newer ? 'justify-end font-medium' : 'text-muted-foreground')}>
      {ink && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: rgbCss(ink) }} />}
      <MiddleTruncate text={children} tail={12} />
    </span>
  )
}
