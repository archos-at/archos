'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { asWebAnimation, motionBase, motionDeliberate, prefersReducedMotion } from '@/components/motion'

const PART = '[data-card-part]'
const CLEARS_AT = 0.35

const topsOf = (card: HTMLElement): Map<string, number> => {
  const { top } = card.getBoundingClientRect()
  return new Map([...card.querySelectorAll<HTMLElement>(PART)].map((part) => [part.dataset.cardPart ?? '', part.getBoundingClientRect().top - top]))
}

/** From one state of a card to the next, a part both have glides to its new place, and a new one appears once that place is clear. */
export function usePartsGlide(card: RefObject<HTMLElement | null>, state: string | null): void {
  const tops = useRef(new Map<string, number>())
  const last = useRef(state)
  const gliding = useRef<Animation[]>([])
  useLayoutEffect(() => {
    const frame = card.current
    if (!frame || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => {
      if (!gliding.current.some(({ playState }) => playState === 'running')) tops.current = topsOf(frame)
    })
    watch.observe(frame)
    return () => watch.disconnect()
  })
  useLayoutEffect(() => {
    const frame = card.current
    const before = last.current
    last.current = state
    if (!frame || before === state) return
    const from = tops.current
    tops.current = topsOf(frame)
    if (before === null || prefersReducedMotion()) return
    gliding.current = [...frame.querySelectorAll<HTMLElement>(PART)].flatMap((part) => {
      const key = part.dataset.cardPart ?? ''
      const by = (from.get(key) ?? 0) - (tops.current.get(key) ?? 0)
      const isNew = !from.has(key)
      if (!isNew && Math.abs(by) < 1) return []
      return (
        part.animate?.(
          isNew ? [{ opacity: 0 }, { opacity: 0, offset: CLEARS_AT }, {}] : [{ translate: `0 ${by}px` }, {}],
          asWebAnimation(isNew ? motionDeliberate : motionBase)
        ) ?? []
      )
    })
  }, [card, state])
}
