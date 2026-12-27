'use client'

import { type JSX, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FloatingToolbar } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

const GAP = 8
const PILL_HEIGHT = 28
const COARSE_PILL_HEIGHT = 44
const EDGE = 12

const placeOf = (rect: DOMRect, coarse: boolean, width: number): { top: number; left: number } => {
  const height = coarse ? COARSE_PILL_HEIGHT : PILL_HEIGHT
  const above = rect.top - GAP - height
  const below = rect.bottom + GAP
  const top = coarse || above < EDGE ? Math.min(below, window.innerHeight - height - EDGE) : above
  const half = Math.min(width, window.innerWidth - 2 * EDGE) / 2
  const left = Math.min(Math.max(rect.left + rect.width / 2, EDGE + half), window.innerWidth - EDGE - half)
  return { top, left }
}

export function useSelectionReading<T>(
  read: (selection: Selection | null) => T | null
): { selected: T | null; clear: () => void; pillRef: RefObject<HTMLDivElement | null> } {
  const [selected, setSelected] = useState<T | null>(null)
  const pillRef = useRef<HTMLDivElement>(null)
  const readRef = useRef(read)
  useEffect(() => {
    readRef.current = read
  })

  useEffect(() => {
    let frame = 0
    let dragging = false
    const readNow = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setSelected(readRef.current(document.getSelection())))
    }
    const onSelectionChange = () => {
      if (!dragging) readNow()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (pillRef.current?.contains(event.target as Node | null)) return
      dragging = true
      setSelected(null)
    }
    const onPointerUp = () => {
      dragging = false
      readNow()
    }
    document.addEventListener('selectionchange', onSelectionChange)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('pointercancel', onPointerUp)
    window.addEventListener('scroll', onSelectionChange, true)
    window.addEventListener('resize', onSelectionChange)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('pointercancel', onPointerUp)
      window.removeEventListener('scroll', onSelectionChange, true)
      window.removeEventListener('resize', onSelectionChange)
    }
  }, [])

  const clear = useCallback(() => {
    document.getSelection()?.removeAllRanges()
    setSelected(null)
  }, [])

  return { selected, clear, pillRef }
}

/** A modal dialog turns pointer events off on the body: inside one, pass the positioned element the selection sits in as `container`. */
export function SelectionPill({
  rect,
  coarse,
  pillRef,
  testId,
  container = null,
  children,
}: {
  rect: DOMRect
  coarse: boolean
  pillRef: RefObject<HTMLDivElement | null>
  testId: string
  container?: HTMLElement | null
  children: ReactNode
}): JSX.Element {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    setWidth(pillRef.current?.offsetWidth ?? 0)
  })
  const place = placeOf(rect, coarse, width)
  const origin = container?.getBoundingClientRect()
  return createPortal(
    <div
      ref={pillRef}
      className={cn('z-50 w-max -translate-x-1/2', origin ? 'absolute' : 'fixed')}
      style={origin ? { top: place.top - origin.top, left: place.left - origin.left } : place}
      data-testid={testId}
    >
      <FloatingToolbar>{children}</FloatingToolbar>
    </div>,
    container ?? document.body
  )
}
