'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { prefersReducedMotion } from '@/components/motion'
import { glideScrollTo, type GlideHandle } from '@/components/motion/glide-scroll'

const SETTLED_MS = 600
const READER_EVENTS = ['wheel', 'touchmove', 'keydown'] as const

function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at
  return null
}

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

/** When what a card is about changes under the reader's eyes, its first line glides back into view, unless they scroll themselves. */
export function useStateInView<Element extends HTMLElement>(state: string | null): RefObject<Element | null> {
  const card = useRef<Element | null>(null)
  const last = useRef(state)
  const wasSeen = useRef(true)
  useEffect(() => {
    if (!card.current || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(([entry]) => {
      wasSeen.current = entry.isIntersecting
    })
    watch.observe(card.current)
    return () => watch.disconnect()
  }, [])
  const bringBack = useCallback((): GlideHandle | null => {
    const line = card.current?.querySelector<HTMLElement>('[data-card-state]')
    const scroller = line && scrollerOf(line)
    if (!line || !scroller) return null
    const by = missing(line, scroller)
    return Math.abs(by) < 1 ? null : glideScrollTo(scroller, scroller.scrollTop + by, { reducedMotion: prefersReducedMotion() })
  }, [])
  useLayoutEffect(() => {
    const before = last.current
    last.current = state
    if (before === null || state === null || before === state) return
    if (!wasSeen.current) return
    let glide = bringBack()
    const settled = setTimeout(() => {
      glide = bringBack()
    }, SETTLED_MS)
    const stop = (): void => {
      glide?.stop()
      clearTimeout(settled)
      for (const type of READER_EVENTS) window.removeEventListener(type, stop)
    }
    for (const type of READER_EVENTS) window.addEventListener(type, stop, { passive: true })
    return stop
  }, [bringBack, state])
  return card
}
