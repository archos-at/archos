'use client'

import { flushSync } from 'react-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { drawnPins } from '../lib/drawn-pins'
import { pinStacks } from '../lib/pin-stacks'
import {
  bodyOf,
  layOutPlanTags,
  PIN_PX,
  WIDE_PIN_PX,
  type Share,
  type TagLayout,
  type TagToLay,
} from '../lib/plan-tag-layout'
import { focusDots } from '../lib/review-balls'
import type { DocumentReview } from './use-document-review'

const SETTLE_MS = 160
const TEXT_LAYER = '[data-testid="pdf-text-layer"]'
const LABELS = '[data-testid="change-mark-label"], [data-testid="change-mark-fold"], [data-testid="change-mark-fold-count"]'

type Size = { width: number; height: number }
type TagReview = Pick<DocumentReview, 'annotations' | 'documentId' | 'selectedId' | 'hoveredId' | 'focus' | 'findingFilter' | 'listed'> & {
  older: boolean
}

export function sharesOf(boxes: Iterable<Element>, frame: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): Share[] {
  if (frame.width <= 0 || frame.height <= 0) return []
  const shares: Share[] = []
  for (const node of boxes) {
    if (!node.textContent?.trim()) continue
    const rect = node.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    shares.push({
      x: (rect.left - frame.left) / frame.width,
      y: (rect.top - frame.top) / frame.height,
      w: rect.width / frame.width,
      h: rect.height / frame.height,
    })
  }
  return shares
}

const sameShares = (a: readonly Share[], b: readonly Share[]): boolean =>
  a.length === b.length && a.every((one, at) => one.x === b[at].x && one.y === b[at].y && one.w === b[at].w && one.h === b[at].h)

export function tagsToLay(
  review: TagReview,
  { page, size }: { page: number; size: Size }
): TagToLay[] {
  const { annotations, documentId, selectedId, hoveredId, focus, findingFilter, listed, older } = review
  const { pins, ghosts } = drawnPins(annotations, { page, documentId, selectedId, focus, findingFilter, older, focused: true })
  const dotted = focusDots(focus) ? new Set(listed.map((annotation) => annotation.id)) : null
  const apart = new Set([selectedId, hoveredId].filter((id): id is string => id !== null))
  const { stacks, stacked } = pinStacks(pins, size, apart)
  const leads = [
    ...stacks.map((stack) => ({ lead: stack[0], w: WIDE_PIN_PX, h: WIDE_PIN_PX })),
    ...[...pins, ...ghosts]
      .filter((annotation) => !stacked.has(annotation.id))
      .filter((annotation) => dotted === null || dotted.has(annotation.id) || annotation.id === selectedId)
      .map((annotation) => ({ lead: annotation, w: annotation.number >= 100 ? WIDE_PIN_PX : PIN_PX, h: PIN_PX })),
  ].sort((a, b) => a.lead.number - b.lead.number)
  return leads.map(({ lead, w, h }): TagToLay => ({ id: lead.id, point: { x: lead.x, y: lead.y }, w, h }))
}

function usePageBoxes(anchor: RefObject<HTMLElement | null>): { size: Size; text: readonly Share[]; labels: readonly Share[] } {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [text, setText] = useState<readonly Share[]>([])
  const [labels, setLabels] = useState<readonly Share[]>([])
  useEffect(() => {
    const node = anchor.current
    const sheet = node?.parentElement?.parentElement
    if (!node || !sheet) return
    const textLayer = sheet.querySelector<HTMLElement>(TEXT_LAYER)
    const readText = () => {
      const next = textLayer ? sharesOf(textLayer.querySelectorAll('span:not(.markedContent)'), textLayer.getBoundingClientRect()) : []
      setText((current) => (sameShares(current, next) ? current : next))
    }
    let frame = 0
    const readLabels = () => {
      frame = 0
      const next = sharesOf(sheet.querySelectorAll(LABELS), node.getBoundingClientRect())
      setLabels((current) => (sameShares(current, next) ? current : next))
    }
    const soon = () => {
      if (frame === 0) frame = requestAnimationFrame(readLabels)
    }
    readText()
    readLabels()
    let textRest = 0
    const stops: (() => void)[] = []
    if (typeof ResizeObserver !== 'undefined') {
      const resize = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect
        flushSync(() => setSize((current) => (current.width === width && current.height === (height || 0) ? current : { width, height: height || 0 })))
        soon()
      })
      resize.observe(node)
      stops.push(() => resize.disconnect())
    }
    const overlay = node.parentElement
    if (typeof MutationObserver !== 'undefined' && overlay) {
      const textWatch = new MutationObserver(() => {
        window.clearTimeout(textRest)
        textRest = window.setTimeout(readText, SETTLE_MS)
      })
      if (textLayer) textWatch.observe(textLayer, { childList: true, subtree: true })
      const labelWatch = new MutationObserver(soon)
      const watchMarks = () => {
        labelWatch.disconnect()
        const marks = Array.from(overlay.children).find((child) => child.getAttribute('data-testid') === 'change-marks')
        if (marks) labelWatch.observe(marks, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
        soon()
      }
      const overlayWatch = new MutationObserver(watchMarks)
      overlayWatch.observe(overlay, { childList: true })
      watchMarks()
      stops.push(() => textWatch.disconnect(), () => labelWatch.disconnect(), () => overlayWatch.disconnect())
    }
    return () => {
      window.clearTimeout(textRest)
      if (frame !== 0) cancelAnimationFrame(frame)
      for (const stop of stops) stop()
    }
  }, [anchor])
  return { size, text, labels }
}

/** Where the plan's pins stand on one page, clear of its text, its change labels and each other; a place kept at rest stays while it is free. `taken` is what they, the text and the labels cover. */
export function usePlanTags({
  page,
  review,
}: {
  page: number
  review: TagReview
}): { anchor: RefObject<HTMLSpanElement | null>; tags: TagLayout | null; size: Size; taken: readonly Share[] } {
  const anchor = useRef<HTMLSpanElement | null>(null)
  const { size, text, labels } = usePageBoxes(anchor)
  const { annotations, documentId, selectedId, hoveredId, focus, findingFilter, listed, older } = review
  const tags = useMemo(
    () =>
      tagsToLay(
        { annotations, documentId, selectedId, hoveredId, focus, findingFilter, listed, older },
        { page, size }
      ),
    [annotations, documentId, selectedId, hoveredId, focus, findingFilter, listed, older, page, size]
  )
  const [layout, setLayout] = useState<TagLayout | null>(null)
  const settled = useRef<{ field: string; layout: TagLayout } | null>(null)
  const { width, height } = size
  useLayoutEffect(() => {
    const field = tags.map((tag) => `${tag.id}:${tag.point.x},${tag.point.y}:${tag.w}x${tag.h}`).join(';')
    if (settled.current?.field !== field) settled.current = null
    const next = layOutPlanTags({ tags, text, labels, size: { width, height }, previous: settled.current?.layout ?? null })
    setLayout(next)
    if (width <= 0) return
    const rest = window.setTimeout(() => {
      settled.current = { field, layout: next }
    }, SETTLE_MS)
    return () => window.clearTimeout(rest)
  }, [tags, text, labels, width, height])
  const taken = useMemo(() => {
    if (!layout || width <= 0 || height <= 0) return [...text, ...labels]
    const pins = tags.flatMap((tag): Share[] => {
      const spot = layout.get(tag.id)
      if (!spot) return []
      const body = bodyOf(tag, { x: tag.point.x * width, y: tag.point.y * height }, spot)
      return [{ x: body.x / width, y: body.y / height, w: body.w / width, h: body.h / height }]
    })
    return [...text, ...labels, ...pins]
  }, [layout, tags, text, labels, width, height])
  return { anchor, tags: layout, size, taken }
}
