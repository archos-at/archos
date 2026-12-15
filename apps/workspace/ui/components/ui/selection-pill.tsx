'use client'

import { type JSX, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FloatingToolbar } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

const GAP = 8
const PILL_HEIGHT = 28
const COARSE_PILL_HEIGHT = 44
const EDGE = 12

const placeOf = (rect: DOMRect, coarse: boolean): { top: number; left: number } => {
  const height = coarse ? COARSE_PILL_HEIGHT : PILL_HEIGHT
  const above = rect.top - GAP - height
  const below = rect.bottom + GAP
  const top = coarse || above < EDGE ? Math.min(below, window.innerHeight - height - EDGE) : above
  const left = Math.min(Math.max(rect.left + rect.width / 2, EDGE), window.innerWidth - EDGE)
  return { top, left }
}

export interface SelectionWithin {
  source: string
  text: string
  rect: DOMRect
  element: Element
  range: Range
}

const markedBy = (node: Node | null, attribute: string): Element | null => {
  const element = node instanceof Element ? node : (node?.parentElement ?? null)
  return element?.closest(`[${attribute}]`) ?? null
}

export function selectionWithin(selection: Selection | null, attribute: string): SelectionWithin | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const marked = markedBy(selection.anchorNode, attribute)
  if (!marked || marked !== markedBy(selection.focusNode, attribute)) return null
  const source = marked.getAttribute(attribute)
  const text = selection.toString()
  if (!source || !text.trim()) return null
  const range = selection.getRangeAt(0)
  return { source, text, rect: range.getBoundingClientRect(), element: marked, range }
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
  const place = placeOf(rect, coarse)
  const origin = container?.getBoundingClientRect()
  return createPortal(
    <div
      ref={pillRef}
      className={cn('z-50 -translate-x-1/2', origin ? 'absolute' : 'fixed')}
      style={origin ? { top: place.top - origin.top, left: place.left - origin.left } : place}
      data-testid={testId}
    >
      <FloatingToolbar>{children}</FloatingToolbar>
    </div>,
    container ?? document.body
  )
}
