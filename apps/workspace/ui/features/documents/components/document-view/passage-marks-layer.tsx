'use client'

import { type JSX, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Passage } from '@/lib/annotations/passage-wire'
import { isLive } from '@/lib/annotations/types'
import type { PassageMark, PassageMarks } from '../../hooks/use-passage-marks'
import { findPassage, offsetAtPoint, rangeOf, textNodesOf, type TextSpan } from '../../lib/passage-anchor'
import { MissingMarks, PassageThreads, type PassageSpot } from './passage-threads'

const SHOWN = 'passage-mark-shown'
const OPEN = 'passage-marks'
const CLOSED = 'passage-marks-closed'

interface Placed extends PassageSpot {
  span: TextSpan
  range: Range
}

function placeOn(root: HTMLElement, layer: HTMLElement, text: string, passage: Passage): Placed | null {
  const span = findPassage(text, passage)
  const range = span && rangeOf(root, span)
  if (!span || !range) return null
  const origin = layer.getBoundingClientRect()
  const rects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : []
  const first = rects[0] ?? range.getBoundingClientRect()
  const last = rects[rects.length - 1] ?? first
  return {
    span,
    range,
    left: first.left - origin.left,
    pin: { x: last.right - origin.left, y: last.top - origin.top + 4 },
    foot: last.bottom - origin.top,
  }
}

function usePlaced(marks: readonly PassageMark[], draft: Passage | null, sourceRef: RefObject<HTMLElement | null>, layerRef: RefObject<HTMLElement | null>) {
  const [placed, setPlaced] = useState<{ marks: Map<string, Placed>; draft: Placed | null; width: number; of: readonly unknown[] }>({ marks: new Map(), draft: null, width: 0, of: [] })
  useLayoutEffect(() => {
    const root = sourceRef.current
    const layer = layerRef.current
    if (!root || !layer) return
    const place = () => {
      const { text } = textNodesOf(root)
      const found = new Map<string, Placed>()
      for (const mark of marks) {
        const at = placeOn(root, layer, text, mark.passage)
        if (at) found.set(mark.id, at)
      }
      setPlaced({ marks: found, draft: draft && placeOn(root, layer, text, draft), width: layer.getBoundingClientRect().width, of: [marks, draft] })
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(root)
    root.addEventListener('scroll', place)
    return () => {
      observer?.disconnect()
      root.removeEventListener('scroll', place)
    }
  }, [marks, draft, sourceRef, layerRef])
  return { ...placed, isPlaced: placed.of[0] === marks && placed.of[1] === draft }
}

function useHighlights(marks: readonly PassageMark[], placed: ReadonlyMap<string, Placed>, shown: Range | null) {
  useEffect(() => {
    const highlights = typeof CSS === 'undefined' ? undefined : CSS.highlights
    if (!highlights || typeof Highlight === 'undefined') return
    const rangesOf = (live: boolean) =>
      marks.flatMap((mark) => {
        const range = placed.get(mark.id)?.range
        return range && range !== shown && isLive(mark) === live ? [range] : []
      })
    highlights.set(OPEN, new Highlight(...rangesOf(true)))
    highlights.set(CLOSED, new Highlight(...rangesOf(false)))
    highlights.set(SHOWN, new Highlight(...(shown ? [shown] : [])))
    return () => {
      for (const name of [OPEN, CLOSED, SHOWN]) highlights.delete(name)
    }
  }, [marks, placed, shown])
}

/** The Anmerkungen of a text file on its words: each quoted passage washed in ink with its number at its end, a click on it opens its thread below it. */
export function PassageMarksLayer({
  marks,
  sourceRef,
  linkBase = null,
}: {
  marks: PassageMarks
  sourceRef: RefObject<HTMLElement | null>
  linkBase?: string | null
}): JSX.Element {
  const layerRef = useRef<HTMLDivElement | null>(null)
  const { review } = marks
  const draft = review.draft?.passage ?? null
  const placed = usePlaced(marks.marks, draft, sourceRef, layerRef)
  const selected = marks.marks.find((mark) => mark.id === review.selectedId) ?? null
  const shown = draft ? placed.draft : selected ? (placed.marks.get(selected.id) ?? null) : null
  useHighlights(marks.marks, placed.marks, shown?.range ?? null)

  const { select } = review
  useEffect(() => {
    const root = sourceRef.current
    if (!root) return
    const onClick = (event: MouseEvent) => {
      if (!document.getSelection()?.isCollapsed) return
      const offset = offsetAtPoint(root, event.clientX, event.clientY)
      if (offset === null) return
      const hit = [...placed.marks].find(([, at]) => at.span.start <= offset && offset < at.span.end)
      if (hit) select(hit[0])
    }
    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
  }, [placed.marks, select, sourceRef])

  return (
    <PassageThreads layerRef={layerRef} marks={marks} spots={placed.marks} draftSpot={placed.draft} isPlaced={placed.isPlaced} width={placed.width} linkBase={linkBase}>
      <MissingMarks marks={marks} spots={placed.marks} className="pointer-events-auto absolute inset-x-0 top-full mt-2 px-1" />
    </PassageThreads>
  )
}
