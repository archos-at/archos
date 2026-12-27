'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import { animate } from 'motion/react'
import { motionTravel, prefersReducedMotion } from '@/components/motion'
import { PlaceMarks, type PlaceMark } from '@/components/place-marks'
import { NEWER_INK, OLDER_INK, rgbCss } from '@/features/documents/revision-inks'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import { share, SheetStage } from '../host/sheet-stage'
import { WHOLE_SHEET, zoomOnto, type Zoom } from '../host/zoom'
import { ChangesOverlay, useChangesOverlay } from './changes-overlay'
import { olderTransform, type ComparedPage } from './compare-result'

export type CompareMode = 'overlay' | 'swipe'
export interface Sheets {
  older: string
  newer: string
}

const KEY_STEP = 0.05
const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP, Home: -1, End: 1 }

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

const CROWDED_BELOW = 440
const CLOSEST_WITH_ROOM_AROUND = 2.4
const BESIDE_THE_CHANGE = 0.03
const HANDLE_ROOM = 24
const WORD_ROOM = 74

export const lookAt = (change: CompareRegion | null): Zoom => (change ? zoomOnto(change, CLOSEST_WITH_ROOM_AROUND) : WHOLE_SHEET)

/** Left of the change once the view has reached it: the change is seen whole in the newer version, and a drag brings the older one over it. */
export function restingPlace(change: CompareRegion | null): number {
  if (!change) return 0.5
  const { scale, x } = lookAt(change)
  return Math.min(0.9, Math.max(0.1, change.x * scale - x - BESIDE_THE_CHANGE))
}

interface PlanStageProps {
  sheets: Sheets
  compared: ComparedPage
  mode: CompareMode
  picked: CompareRegion | null
  hovered: CompareRegion | null
  zoom: Zoom
  onZoom: (zoom: Zoom) => void
  onPick: (region: CompareRegion | null) => void
  onHover: (region: CompareRegion | null) => void
  onLetGo: () => void
}

export function PlanStage({ sheets, compared, mode, picked, hovered, zoom, onZoom, onPick, onHover, onLetGo }: PlanStageProps) {
  const t = useTranslations(mcpAppsCopy)
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [drawn, setDrawn] = useState(false)
  const showDrawn = useCallback(() => setDrawn(true), [])
  const { overlay, ink, settled } = useChangesOverlay(sheets, compared.alignment)
  const overlaid = mode === 'overlay'
  const { at: divider, move: moveDivider } = useDivider(overlaid, picked)
  const hold = useHold(frame, moveDivider)

  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const view = useMemo(() => ({ left: zoom.x * size.width, top: zoom.y * size.height, ...size }), [zoom, size])
  const sheet = { width: size.width * zoom.scale, height: size.height * zoom.scale }
  const namedBelow = size.width < CROWDED_BELOW
  const marks = compared.changes.map(
    (change, index): PlaceMark => ({
      key: String(index),
      sign: index + 1,
      words: namedBelow ? undefined : change.label,
      name: change.label ?? String(index + 1),
      box: change,
      active: picked === change || hovered === change,
      pressed: picked === change,
      preview: (on) => onHover(on ? change : null),
      press: () => onPick(picked === change ? null : change),
      data: { 'data-testid': 'plan-stage-change' },
    }),
  )
  return (
    <>
      <SheetStage
        frame={frame}
        zoom={zoom}
        onZoom={onZoom}
        glides={false}
        onBareTap={onLetGo}
        testId="plan-stage"
        over={
          <>
            {!overlaid && <DividerLine at={divider} hold={hold} />}
            <div
              className="pointer-events-none absolute top-0 left-0 [&>button]:pointer-events-auto"
              style={{ ...sheet, transform: `translate(${-view.left}px, ${-view.top}px)` }}
            >
              {size.height > 0 && <PlaceMarks marks={marks} size={sheet} ink={ink} ready={settled && (drawn || !overlay)} view={view} repeated />}
            </div>
          </>
        }
      >
        <Sheet src={sheets.newer} alt={t('planCompare.newerSheet', { name: compared.newerName })} />
        <ChangesOverlay overlay={overlay} shown={overlaid} onDrawn={showDrawn} />
        {!overlaid && (
          <div className="absolute inset-0 overflow-hidden bg-white" style={{ clipPath: `inset(0 ${share(1 - (zoom.x + divider) / zoom.scale)} 0 0)` }}>
            <div className="absolute inset-0 origin-top-left" style={{ transform: olderTransform(compared.alignment, size.width, size.height) }}>
              <Sheet src={sheets.older} alt={t('planCompare.olderSheet', { name: compared.olderName })} filled />
            </div>
          </div>
        )}
      </SheetStage>
      {overlaid ? <InkLegend /> : <DividerHandle width={size.width} at={divider} hold={hold} onMove={moveDivider} />}
    </>
  )
}

/** Where the two versions meet: it comes in from the side, travels to each change with the view, and is the person's as soon as they take it. */
function useDivider(hidden: boolean, picked: CompareRegion | null): { at: number; move: (to: (at: number) => number) => void } {
  const [at, setAt] = useState(0)
  const drawn = useRef(0)
  const running = useRef<{ stop: () => void } | null>(null)
  const wasHidden = useRef(true)
  const move = useCallback((to: (at: number) => number) => {
    running.current?.stop()
    drawn.current = to(drawn.current)
    setAt(drawn.current)
  }, [])
  useEffect(() => {
    const comesIn = wasHidden.current
    wasHidden.current = hidden
    if (hidden || !(comesIn || picked)) return
    if (comesIn) drawn.current = 0
    const draw = (next: number) => {
      drawn.current = next
      setAt(next)
    }
    running.current = animate(drawn.current, restingPlace(picked), { ...motionTravel, ...(prefersReducedMotion() && { duration: 0 }), onUpdate: draw })
    return () => running.current?.stop()
  }, [hidden, picked])
  return { at, move }
}

interface Hold {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void
  onPointerMove: (event: PointerEvent<HTMLElement>) => void
  onPointerUp: () => void
  onPointerCancel: () => void
}

function useHold(frame: RefObject<HTMLDivElement | null>, onMove: (to: (at: number) => number) => void): Hold {
  const [held, setHeld] = useState(false)
  const letGo = () => setHeld(false)
  return {
    onPointerDown: (event) => {
      if (event.button !== 0) return
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      setHeld(true)
    },
    onPointerMove: ({ clientX }) => {
      const box = frame.current?.getBoundingClientRect()
      if (held && box) onMove(() => clamp((clientX - box.left) / box.width))
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
  }
}

function DividerLine({ at, hold }: { at: number; hold: Hold }) {
  return (
    <div className="pointer-events-none absolute inset-0" style={{ transform: `translateX(${share(at)})` }}>
      <span aria-hidden className="bg-paper-ink absolute inset-y-0 left-0 w-px" />
      <div aria-hidden {...hold} className="pointer-events-auto absolute inset-y-0 -left-3 w-6 cursor-ew-resize touch-none" />
    </div>
  )
}

const LEGEND_ROW = '-my-1 relative flex h-9 items-center text-xs'

/** Under the sheet, between the names of the two versions, so it never lies on the drawing or on a dot. A name steps aside when the handle reaches it. */
function DividerHandle({ width, at, hold, onMove }: { width: number; at: number; hold: Hold; onMove: (to: (at: number) => number) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const turn = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    if (step === undefined) return
    event.preventDefault()
    onMove((from) => clamp(from + step))
  }
  const percent = Math.round(at * 100)
  const inwards = Math.max(0, HANDLE_ROOM - at * width) - Math.max(0, HANDLE_ROOM - (1 - at) * width)
  const word = (room: number) => cn('transition-opacity duration-quick motion-reduce:transition-none', room < WORD_ROOM && 'opacity-0')
  return (
    <div className={cn(LEGEND_ROW, 'justify-between')} data-testid="plan-compare-legend">
      <span className={word(at * width)}>{t('planCompare.before')}</span>
      <span className={word((1 - at) * width)}>{t('planCompare.after')}</span>
      <div className="pointer-events-none absolute inset-0" style={{ transform: `translateX(${share(at)})` }}>
        <span aria-hidden className="bg-paper-ink absolute -top-2 bottom-1/2 left-0 w-px" />
        <div
          role="slider"
          style={{ translate: `${inwards}px 0` }}
          tabIndex={0}
          aria-label={t('planCompare.divider')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={t('planCompare.dividerAt', { share: percent })}
          data-testid="plan-stage-divider"
          onKeyDown={turn}
          {...hold}
          className="group pointer-events-auto absolute -top-1 -left-5.5 flex size-11 cursor-ew-resize touch-none items-center justify-center outline-none!"
        >
          <span className="bg-paper-ink text-paper-ink-foreground group-focus-visible:ring-ring relative flex size-9 items-center justify-center rounded-full shadow-md transition-transform duration-quick group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-offset-2 group-active:scale-95 motion-reduce:transition-none">
            <ChevronsLeftRight aria-hidden className="size-4" />
          </span>
        </div>
      </div>
    </div>
  )
}

function Sheet({ src, alt, filled = false }: { src: string; alt: string; filled?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element -- a data URL in a host's frame; there is no image optimizer there
  return <img src={src} alt={alt} draggable={false} className={filled ? 'block size-full' : 'block h-auto w-full'} />
}

export function InkLegend() {
  const t = useTranslations(mcpAppsCopy)
  return (
    <ul aria-label={t('planCompare.legend')} className={cn(LEGEND_ROW, 'gap-4')} data-testid="plan-compare-legend">
      {([['added', NEWER_INK], ['gone', OLDER_INK]] as const).map(([key, ink]) => (
        <li key={key} className="flex items-center gap-1.5">
          <span aria-hidden className="ring-border size-3 rounded-[3px] ring-1" style={{ background: rgbCss(ink) }} />
          {t(`planCompare.${key}`)}
        </li>
      ))}
    </ul>
  )
}
