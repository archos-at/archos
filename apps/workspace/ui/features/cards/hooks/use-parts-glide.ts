'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { asWebAnimation, motionBase, motionDeliberate, prefersReducedMotion } from '@/components/motion'

const PART = '[data-card-part]'
const LOOK = '[data-card-look]'
const CLEARS_AT = 0.35
const GHOST_IS_NOT = ['role', 'data-testid', 'data-card-part', 'data-card-look', 'data-card-state'] as const

type Tops = Map<string, number>
interface Place {
  top: number
  left?: number
  width?: number
}
type Looks = Map<string, { element: HTMLElement | SVGElement; place: Place }>

const topsOf = (card: HTMLElement): Tops => {
  const { top } = card.getBoundingClientRect()
  return new Map([...card.querySelectorAll<HTMLElement>(PART)].map((part) => [part.dataset.cardPart ?? '', part.getBoundingClientRect().top - top]))
}

const looksOf = (card: HTMLElement): Looks => {
  const frame = card.getBoundingClientRect()
  return new Map(
    [...card.querySelectorAll<HTMLElement | SVGElement>(LOOK)].map((element) => {
      const { top, left, width } = element.getBoundingClientRect()
      return [element.dataset.cardLook ?? '', { element, place: { top: top - frame.top, left: left - frame.left, width } }]
    })
  )
}

/** What stood there a moment ago, taken from the page already, fades out over what takes its place. */
function fadeOut(element: Element, host: Element, { top, left, width }: Place, fading: Keyframe[], timing: KeyframeAnimationOptions): void {
  const ghost = element.cloneNode(true) as HTMLElement | SVGElement
  ghost.setAttribute('inert', '')
  ghost.setAttribute('aria-hidden', 'true')
  for (const marked of [ghost, ...ghost.querySelectorAll('*')]) for (const name of GHOST_IS_NOT) marked.removeAttribute(name)
  Object.assign(ghost.style, { position: 'absolute', pointerEvents: 'none', top: `${top}px`, ...(left !== undefined && { left: `${left}px` }), ...(width !== undefined && { width: `${width}px` }) })
  host.append(ghost)
  const remove = (): void => ghost.remove()
  const fade = ghost.animate?.(fading, timing)
  if (fade) void fade.finished.then(remove, remove)
  else remove()
}

/** From one state of a card to the next, a part both have glides to its new place, and a new one appears once that place is clear. A look both have blends over, one without a successor is gone before the new parts appear. */
export function usePartsGlide(card: RefObject<HTMLElement | null>, state: string | null): void {
  const tops = useRef<Tops>(new Map())
  const looks = useRef<Looks>(new Map())
  const last = useRef(state)
  const gliding = useRef<Animation[]>([])
  useLayoutEffect(() => {
    const frame = card.current
    if (!frame || typeof ResizeObserver === 'undefined') return
    const look = (): void => {
      if (gliding.current.some(({ playState }) => playState === 'running')) return
      tops.current = topsOf(frame)
      looks.current = looksOf(frame)
    }
    const resized = new ResizeObserver(look)
    const redrawn = new MutationObserver(look)
    resized.observe(frame)
    redrawn.observe(frame, { childList: true, subtree: true })
    return () => {
      resized.disconnect()
      redrawn.disconnect()
    }
  })
  useLayoutEffect(() => {
    const frame = card.current
    const before = last.current
    last.current = state
    if (!frame || before === state) return
    const from = tops.current
    const seen = looks.current
    const to = topsOf(frame)
    tops.current = to
    looks.current = looksOf(frame)
    if (before === null || prefersReducedMotion()) return
    for (const [key, { element, place }] of seen) {
      if (element.isConnected) continue
      const host = looks.current.get(key)?.element.parentElement
      if (host) fadeOut(element, host, { top: 0 }, [{ opacity: 1 }, { opacity: 0 }], asWebAnimation(motionBase))
      else fadeOut(element, frame, place, [{ opacity: 1 }, { opacity: 0, offset: CLEARS_AT }, { opacity: 0 }], asWebAnimation(motionDeliberate))
    }
    gliding.current = [...frame.querySelectorAll<HTMLElement>(PART)].flatMap((part) => {
      const key = part.dataset.cardPart ?? ''
      const old = from.get(key)
      const by = old === undefined ? 0 : old - (to.get(key) ?? 0)
      if (old !== undefined && Math.abs(by) < 1) return []
      return (
        part.animate?.(
          old === undefined ? [{ opacity: 0 }, { opacity: 0, offset: CLEARS_AT }, {}] : [{ translate: `0 ${by}px` }, {}],
          asWebAnimation(old === undefined ? motionDeliberate : motionBase)
        ) ?? []
      )
    })
  }, [card, state])
}
