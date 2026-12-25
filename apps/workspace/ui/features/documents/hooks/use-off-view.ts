'use client'

import { useEffect, useState, type RefObject } from 'react'
import { seen, type PixelBox, type Point, type SheetView } from '@/components/place-marks'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import { BAR, INSET, layoutOffset, sameBox, scrollerOf, TOOLS } from './use-sheet-view'

export type PlaceOnPage = Pick<AnswerOnPlan['places'][number], 'letter' | 'page' | 'box'> & { sign?: string | number }

export interface OffView {
  stage: HTMLElement
  view: SheetView
  spot: Point
}

const TEXT = '[data-testid="pdf-text-layer"] span:not(.markedContent)'

const pageOf = (stage: HTMLElement, page: number): HTMLElement | null => stage.querySelector<HTMLElement>(`[data-page="${page}"]`)

const gliding = (stage: HTMLElement, { page }: PlaceOnPage): boolean => {
  const sheet = pageOf(stage, page)
  const running = stage.getAnimations?.({ subtree: true }) ?? []
  return running.some(({ effect }) => effect instanceof KeyframeEffect && effect.target?.contains(sheet))
}

const carriersOf = (stage: HTMLElement, page: number): HTMLElement[] => {
  const carriers: HTMLElement[] = []
  for (let node = pageOf(stage, page); node && node !== stage; node = node.parentElement) carriers.push(node)
  return carriers
}

const zooming = (stage: HTMLElement, page: number): boolean => carriersOf(stage, page).some((node) => node.style.transform !== '')

const dotOf = (stage: HTMLElement, { page, letter }: PlaceOnPage): HTMLElement | null =>
  pageOf(stage, page)?.querySelector<HTMLElement>(`[data-letter="${letter}"] [data-slot="place-marker"]`) ?? null

function offView(stage: HTMLElement, place: PlaceOnPage): OffView | null {
  const { page, box: [x, y, w, h] } = place
  const sheet = pageOf(stage, page)
  const scroller = sheet && scrollerOf(sheet)
  if (!sheet || !scroller) return null
  const frame = stage.getBoundingClientRect()
  const inner = scroller.getBoundingClientRect()
  const [left, top] = [inner.left - frame.left, inner.top - frame.top]
  const rail = scroller.closest('[data-testid="document-view"]')?.querySelector(TOOLS)?.getBoundingClientRect()
  const view: SheetView = {
    left: left + INSET,
    top: top + INSET,
    width: scroller.clientWidth - 2 * INSET,
    height: scroller.clientHeight - INSET - BAR,
    tools: rail && rail.width > 0
      ? { left: rail.left - frame.left - INSET, top: rail.top - frame.top - INSET, width: rail.width + 2 * INSET, height: rail.height + 2 * INSET }
      : null,
  }
  const dot = dotOf(stage, place)
  const at = layoutOffset(dot ?? sheet, scroller)
  const within = dot ? { x: 0, y: 0 } : { x: (x + w / 2) * sheet.offsetWidth, y: (y + h / 2) * sheet.offsetHeight }
  const spot = { x: left + at.left + within.x - scroller.scrollLeft, y: top + at.top + within.y - scroller.scrollTop }
  return seen(view, spot) ? null : { stage, view, spot }
}

const same = (a: OffView | null, b: OffView | null): boolean =>
  a === b || (a !== null && b !== null && a.spot.x === b.spot.x && a.spot.y === b.spot.y && sameBox(a.view, b.view) && sameBox(a.view.tools, b.view.tools))

export function useOffView(anchor: RefObject<HTMLElement | null>, place: PlaceOnPage | null): OffView | null {
  const [off, setOff] = useState<OffView | null>(null)
  useEffect(() => {
    const stage = anchor.current?.offsetParent
    if (!place || !(stage instanceof HTMLElement)) {
      setOff(null)
      return
    }
    let frame = 0
    const read = (): void => {
      frame = 0
      const glides = gliding(stage, place)
      if (glides) soon()
      const next = glides || zooming(stage, place.page) ? null : offView(stage, place)
      setOff((current) => (same(current, next) ? current : next))
    }
    const soon = (): void => {
      if (frame === 0) frame = requestAnimationFrame(read)
    }
    read()
    stage.addEventListener('scroll', soon, { passive: true, capture: true })
    stage.addEventListener('transitionend', soon)
    const moved = new MutationObserver(soon)
    const dot = dotOf(stage, place)
    if (dot) moved.observe(dot, { attributes: true, attributeFilter: ['style'] })
    for (const node of carriersOf(stage, place.page)) moved.observe(node, { attributes: true, attributeFilter: ['style'] })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon)
    resize?.observe(stage)
    const sheet = pageOf(stage, place.page)
    if (sheet) resize?.observe(sheet)
    return () => {
      stage.removeEventListener('scroll', soon, { capture: true })
      stage.removeEventListener('transitionend', soon)
      moved.disconnect()
      resize?.disconnect()
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [anchor, place])
  return off
}

export function drawnWordsOn({ stage, view }: OffView, { page, box: [x, y, w, h] }: PlaceOnPage): (centre: Point, half: number) => number {
  const frame = stage.getBoundingClientRect()
  const boxes = Array.from(stage.querySelectorAll<HTMLElement>(TEXT))
    .filter((node) => node.textContent?.trim())
    .map((node): PixelBox => {
      const { left, top, width, height } = node.getBoundingClientRect()
      return { left: left - frame.left, top: top - frame.top, width, height }
    })
  const sheet = pageOf(stage, page)?.getBoundingClientRect()
  if (sheet) boxes.push({ left: sheet.left - frame.left + x * sheet.width, top: sheet.top - frame.top + y * sheet.height, width: w * sheet.width, height: h * sheet.height })
  const near = boxes.filter((box) => box.top < view.top + view.height && box.top + box.height > view.top)
  return ({ x: cx, y: cy }, half) =>
    near.some((box) => cx + half > box.left && cx - half < box.left + box.width && cy + half > box.top && cy - half < box.top + box.height) ? 1 : 0
}
