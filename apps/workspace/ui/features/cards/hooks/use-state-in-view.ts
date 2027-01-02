'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { prefersReducedMotion } from '@/components/motion'
import { glideScrollTo, type GlideHandle } from '@/components/motion/glide-scroll'
import { scrollerOf } from '@/components/motion/scroller-of'

const SETTLED_MS = 600
const READER_EVENTS = ['wheel', 'touchmove', 'keydown'] as const

const pixels = (length: string): number => Number.parseFloat(length) || 0

/** How far the thread has to scroll until the line stands clear of what lies over its two ends. */
function missing(line: HTMLElement, scroller: HTMLElement): number {
  const { top, bottom } = line.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(line)
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(scroller)
  const above = top - pixels(scrollMarginTop) - (view.top + pixels(scrollPaddingTop))
  const below = bottom + pixels(scrollMarginBottom) - (view.bottom - pixels(scrollPaddingBottom))
  return above < 0 ? above : Math.min(Math.max(below, 0), above)
}

const HIDDEN_AT_MOST = 0.2

/** How far to scroll so that a proposal shows what it is about: its drawing clear of the decision over it, or without one its decision, as far as the first line stays in view. */
function missingOfProposal(line: HTMLElement, scroller: HTMLElement, card: HTMLElement): number {
  const drawing = card.querySelector('svg[data-card-look]')?.getBoundingClientRect()
  const pinned = card.querySelector('[data-pinned]')
  if (!pinned) return 0
  const decision = pinned.getBoundingClientRect()
  const above = line.getBoundingClientRect().top - pixels(getComputedStyle(line).scrollMarginTop) - scroller.getBoundingClientRect().top
  const end = scroller.getBoundingClientRect().bottom - pixels(getComputedStyle(pinned).bottom)
  const hidden = drawing ? drawing.bottom - decision.top : decision.bottom - end
  if (!drawing) return hidden > 0 && hidden <= above ? hidden : 0
  return hidden > drawing.height * HIDDEN_AT_MOST ? Math.max(0, Math.min(hidden, above)) : 0
}

/** When what a card is about changes under the reader's eyes, its first line glides back into view, unless they scroll themselves. */
export function useStateInView(card: RefObject<HTMLElement | null>, state: string | null): void {
  const last = useRef(state)
  const wasSeen = useRef(true)
  useEffect(() => {
    if (!card.current || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(([entry]) => {
      wasSeen.current = entry.isIntersecting
    })
    watch.observe(card.current)
    return () => watch.disconnect()
  }, [card])
  const scrolled = useRef<{ scroller: HTMLElement; top: number } | null>(null)
  useEffect(() => {
    const scroller = card.current && scrollerOf(card.current)
    if (!scroller) return
    const note = (): void => {
      scrolled.current = { scroller, top: scroller.scrollTop }
    }
    note()
    scroller.addEventListener('scroll', note, { passive: true })
    return () => scroller.removeEventListener('scroll', note)
  }, [card, state])
  const bringBack = useCallback((howFar: typeof missing | typeof missingOfProposal = missing): GlideHandle | null => {
    const line = card.current?.querySelector<HTMLElement>('[data-card-state]')
    const scroller = line && scrollerOf(line)
    if (!line || !scroller) return null
    const by = card.current ? howFar(line, scroller, card.current) : 0
    return Math.abs(by) < 1 ? null : glideScrollTo(scroller, scroller.scrollTop + by, { reducedMotion: prefersReducedMotion() })
  }, [card])
  useLayoutEffect(() => {
    const before = last.current
    last.current = state
    if (state === null || before === state || !wasSeen.current) return
    const arrives = before === null
    if (!arrives && scrolled.current) scrolled.current.scroller.scrollTop = scrolled.current.top
    let glide = arrives ? null : bringBack()
    const settled = setTimeout(() => {
      glide = bringBack(arrives ? missingOfProposal : missing)
    }, SETTLED_MS)
    const stop = (): void => {
      glide?.stop()
      clearTimeout(settled)
      for (const type of READER_EVENTS) window.removeEventListener(type, stop)
    }
    for (const type of READER_EVENTS) window.addEventListener(type, stop, { passive: true })
    return stop
  }, [bringBack, state])
}
