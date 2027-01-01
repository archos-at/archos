'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const SETTLED_MS = 450
const READER_EVENTS = ['wheel', 'touchmove', 'keydown'] as const

/** When what a card is about changes under the reader's eyes, its first line comes back into view, unless they scroll themselves. */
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
  const bringBack = useCallback(() => {
    card.current
      ?.querySelector<HTMLElement>('[data-card-state]')
      ?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' })
  }, [])
  useLayoutEffect(() => {
    const before = last.current
    last.current = state
    if (before === null || state === null || before === state) return
    if (!wasSeen.current) return
    bringBack()
    const frame = requestAnimationFrame(bringBack)
    const resized = typeof ResizeObserver === 'undefined' || !card.current ? null : new ResizeObserver(bringBack)
    if (card.current) resized?.observe(card.current)
    const settled = setTimeout(() => {
      resized?.disconnect()
      bringBack()
    }, SETTLED_MS)
    const stop = (): void => {
      cancelAnimationFrame(frame)
      clearTimeout(settled)
      resized?.disconnect()
      for (const type of READER_EVENTS) window.removeEventListener(type, stop)
    }
    for (const type of READER_EVENTS) window.addEventListener(type, stop, { passive: true })
    return stop
  }, [bringBack, state])
  return card
}
