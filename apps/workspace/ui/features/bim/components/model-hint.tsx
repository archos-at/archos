'use client'

import { useEffect, useRef, useState, type JSX, type RefObject } from 'react'
import { Kbd } from '@/components/ui/kbd'

const GAP = 14
const EDGE = 8

/** With a mouse, what the armed tool waits for follows the cursor over the building, below-left of it, and leaves with it. */
export function ModelHintChip({ stageRef, text }: { stageRef: RefObject<HTMLElement | null>; text: string | null }): JSX.Element | null {
  const chip = useRef<HTMLSpanElement | null>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || text === null) return
    const move = (event: PointerEvent) => {
      const onCanvas = event.target instanceof HTMLCanvasElement
      setOver(event.pointerType === 'mouse' && onCanvas)
      const node = chip.current
      if (!node || !onCanvas) return
      const box = stage.getBoundingClientRect()
      const x = event.clientX - box.left
      const y = event.clientY - box.top
      const leftward = x - GAP - node.offsetWidth
      const left = leftward >= EDGE ? leftward : Math.min(x + GAP, box.width - node.offsetWidth - EDGE)
      const below = y + GAP
      const top = below + node.offsetHeight <= box.height - EDGE ? below : y - GAP - node.offsetHeight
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
  }, [stageRef, text])
  if (text === null) return null
  return (
    <span
      ref={chip}
      aria-hidden
      data-testid="model-tool-chip"
      style={over ? undefined : { visibility: 'hidden' }}
      className="bg-foreground text-background rounded-control pointer-events-none absolute top-0 left-0 z-40 inline-flex items-center gap-2 py-1 pr-1 pl-2.5 text-xs font-medium whitespace-nowrap shadow-xs"
    >
      {text}
      <Kbd className="bg-background/15 text-background h-5 border-transparent">Esc</Kbd>
    </span>
  )
}
