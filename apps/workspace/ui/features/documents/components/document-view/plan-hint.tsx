'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { FloatingNote } from '@/components/ui/floating-toolbar'
import { Kbd } from '@/components/ui/kbd'
import { useTranslations, type Translator } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ArmedWait } from '../../lib/file-view-machine'

const CURSOR_GAP_X = 12
const CURSOR_GAP_Y = 16
const BELOW_SNAP_TAG_Y = 48
const EDGE = 8
const MEASURE_WAITS: ReadonlySet<ArmedWait> = new Set(['measure', 'chain', 'sheet'])
const OVER_A_CONTROL = 'button, a, input, [role="menu"], [role="dialog"], [data-slot="floating-toolbar"]'
const OPEN_MENU = '[role="menu"][data-state="open"]'

const device = (touch: boolean) => (touch ? 'touch' : 'pointer')

export function armedSentence(t: Translator, wait: ArmedWait, touch: boolean): string {
  return wait === 'setScale' || wait === 'noScale' ? t(`preview.drawingTools.armed.${wait}`) : t(`preview.drawingTools.armed.${wait}.${device(touch)}`)
}

export function shortHint(t: Translator, wait: ArmedWait, touch: boolean): string {
  return wait === 'setScale' || wait === 'noScale' ? t(`preview.drawingTools.short.${wait}`) : t(`preview.drawingTools.short.${wait}.${device(touch)}`)
}

/** The whole sentence of what the armed tool wants, for a screen reader; one node for every wait, so each change is heard. */
export function ArmedStatus({ waiting, touch }: { waiting: ArmedWait | null; touch: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <p role="status" data-testid="plan-tool-armed" data-tool={waiting ?? undefined} className="sr-only">
      {waiting === null ? null : armedSentence(t, waiting, touch)}
    </p>
  )
}

export function TouchHint({ waiting }: { waiting: ArmedWait | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (waiting === null) return null
  return (
    <FloatingNote aria-hidden data-testid="plan-tool-note" data-tool={waiting} className="text-foreground pointer-events-none">
      {shortHint(t, waiting, true)}
    </FloatingNote>
  )
}

/** Below-left of the cursor, clear of the snap tag and the running length on its right; flipped at the stage's edges. */
export function chipPlace(
  cursor: { x: number; y: number },
  chip: { width: number; height: number },
  stage: { width: number; height: number },
  wait: ArmedWait
): { left: number; top: number } {
  const leftward = cursor.x - CURSOR_GAP_X - chip.width
  const fitsLeft = leftward >= EDGE
  const left = fitsLeft ? leftward : Math.min(cursor.x + CURSOR_GAP_X, stage.width - chip.width - EDGE)
  const below = cursor.y + (fitsLeft || !MEASURE_WAITS.has(wait) ? CURSOR_GAP_Y : BELOW_SNAP_TAG_Y)
  const top = below + chip.height <= stage.height - EDGE ? below : cursor.y - CURSOR_GAP_Y - chip.height
  return { left, top }
}

/** With a mouse, the short hint follows the cursor over the stage and leaves with it, while it rests on a control, or while a right-click menu is open; the cursor is followed while nothing waits too, so a tool taken up by its key finds it where it is. */
export function HintChip({ waiting }: { waiting: ArmedWait | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const chip = useRef<HTMLSpanElement | null>(null)
  const [over, setOver] = useState(false)
  const wait = useRef(waiting)
  wait.current = waiting
  useEffect(() => {
    const stage = chip.current?.parentElement?.parentElement
    if (!stage) return
    const move = (event: PointerEvent) => {
      const node = chip.current
      const control = event.target instanceof Element ? event.target.closest(OVER_A_CONTROL) : null
      const onControl = control !== null && stage.contains(control)
      setOver(event.pointerType === 'mouse' && !onControl && document.querySelector(OPEN_MENU) === null)
      if (!node || wait.current === null) return
      const box = stage.getBoundingClientRect()
      const { left, top } = chipPlace(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        { width: node.offsetWidth, height: node.offsetHeight },
        { width: box.width, height: box.height },
        wait.current
      )
      node.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
    }
    const leave = () => setOver(false)
    stage.addEventListener('pointermove', move, { passive: true })
    stage.addEventListener('pointerleave', leave)
    stage.addEventListener('contextmenu', leave)
    return () => {
      stage.removeEventListener('pointermove', move)
      stage.removeEventListener('pointerleave', leave)
      stage.removeEventListener('contextmenu', leave)
    }
  }, [])
  return (
    <span className="pointer-events-none absolute inset-0 z-40 overflow-hidden" aria-hidden>
      <span
        ref={chip}
        data-testid="plan-tool-chip"
        data-tool={waiting ?? undefined}
        hidden={waiting === null}
        style={over ? undefined : { visibility: 'hidden' }}
        className="bg-foreground text-background rounded-control absolute top-0 left-0 inline-flex items-center gap-2 py-1 pr-1 pl-2.5 text-xs font-medium whitespace-nowrap shadow-xs"
      >
        {waiting === null ? null : shortHint(t, waiting, false)}
        <Kbd className="bg-background/15 text-background h-5 border-transparent">Esc</Kbd>
      </span>
    </span>
  )
}
