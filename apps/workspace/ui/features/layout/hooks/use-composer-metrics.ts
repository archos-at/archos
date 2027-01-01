'use client'

import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { useMotionValue, type MotionValue } from 'motion/react'
import { springGlideOnCompositor, usePrefersReducedMotion } from '@/components/motion'
import { useInputSinceMount } from '@/components/motion/use-input-since-mount'

const COMPOSER_GAP_PX = 32

const GREETING_ABOVE_MIDDLE_PX = 70

const WELCOME_OFFSET_FALLBACK = `round(nearest, calc(50cqh + ${GREETING_ABOVE_MIDDLE_PX}px), 1px)`

export const WELCOME_REST = `var(--welcome-offset, ${WELCOME_OFFSET_FALLBACK})`

export const RESTING_COMPOSER_TOP = `calc(100% - ${WELCOME_REST} + ${COMPOSER_GAP_PX}px)`

/** The room a phone keeps under the greeting for where the project stands, filled or not. */
export const PHONE_STANDING_ROOM = 'mt-6 min-h-11 w-full md:hidden'

const EMPTY_DESKTOP_COMPOSER_HEIGHT = '183px'

/** What the resting composer leaves free under it in an empty chat. */
export const BELOW_COMPOSER = `calc(${WELCOME_REST} - ${COMPOSER_GAP_PX}px - var(--composer-h, ${EMPTY_DESKTOP_COMPOSER_HEIGHT}))`

/** The least an empty chat keeps free at its foot: the composer on the floor and the gap above it. */
export const WELCOME_FLOOR = `calc(var(--composer-h, 9.5rem) + ${COMPOSER_GAP_PX}px)`

const REST_LIFT_FALLBACK = `var(--composer-rest-lift, round(nearest, min(0px, calc(100% - ${GREETING_ABOVE_MIDDLE_PX - COMPOSER_GAP_PX}px - 50cqh)), 1px))`

export const COMPOSER_ON_PHONE_FLOOR = 'max-md:[--composer-rest-lift:0px]'

export const restGeometry = (column: number, composer: number, onFloor = false): { y: number; welcomeOffset: number } => {
  const greetingLine = onFloor ? 0 : column / 2 + GREETING_ABOVE_MIDDLE_PX
  return {
    y: Math.round(Math.min(0, composer + COMPOSER_GAP_PX - greetingLine)),
    welcomeOffset: Math.round(Math.max(greetingLine, composer + COMPOSER_GAP_PX)),
  }
}

const heightOf = (node: Element): number => node.getBoundingClientRect().height

export interface ComposerMetrics {
  composerRef: (node: HTMLDivElement | null) => void
  columnVars: CSSProperties
  composerStyle: { bottom: number; y: MotionValue<number | string> }
  travelling: boolean
}

export function useComposerMetrics(
  isThreadEmpty: boolean,
  keyboardUp = false,
  { predicted = false, phone = false }: { predicted?: boolean; phone?: boolean | null } = {}
): ComposerMetrics {
  const [composerHeight, setComposerHeight] = useState<number | null>(null)
  const [columnHeight, setColumnHeight] = useState<number | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)

  const composerNode = useRef<HTMLDivElement | null>(null)

  const composerRef = useCallback((node: HTMLDivElement | null) => {
    composerNode.current = node
    observerRef.current?.disconnect()
    observerRef.current = null
    if (!node) return
    const column = node.offsetParent
    let published = { composer: -1, column: -1 }
    const read = () => ({ composer: heightOf(node), column: column ? heightOf(column) : -1 })
    const update = (next: typeof published) => {
      published = next
      setComposerHeight(next.composer)
      if (column) setColumnHeight(next.column)
    }
    update(read())
    const ro = new ResizeObserver(() => {
      const next = read()
      if (
        Math.abs(next.composer - published.composer) < 1 &&
        Math.abs(next.column - published.column) < 1
      ) {
        return
      }
      flushSync(() => update(next))
    })
    ro.observe(node)
    if (column) ro.observe(column)
    observerRef.current = ro
  }, [])

  const measured = composerHeight != null && columnHeight != null

  const rest = measured ? restGeometry(columnHeight, composerHeight, keyboardUp) : null
  const restY = keyboardUp || phone === true ? 0 : rest && phone === false ? rest.y : REST_LIFT_FALLBACK
  const composerY = isThreadEmpty ? restY : 0

  const welcomeOffsetRef = useRef<number | null>(null)
  if (isThreadEmpty && rest) {
    welcomeOffsetRef.current = rest.welcomeOffset
  }
  const welcomeOffset = welcomeOffsetRef.current

  const readerActed = useInputSinceMount()
  const [wasEmpty, setWasEmpty] = useState(isThreadEmpty)
  const [wasPredicted, setWasPredicted] = useState(predicted)
  const [travelling, setTravelling] = useState(false)
  if (wasEmpty !== isThreadEmpty) {
    setWasEmpty(isThreadEmpty)
    setTravelling(readerActed.current || wasPredicted)
  }
  if (wasPredicted !== predicted) setWasPredicted(predicted)

  const y = useMotionValue<number | string>(composerY)
  const still = usePrefersReducedMotion()
  const caughtAt = useRef<number | null>(null)
  useLayoutEffect(() => {
    const from = caughtAt.current ?? y.get()
    caughtAt.current = null
    if (from === composerY) return setTravelling(false)
    const node = composerNode.current
    y.jump(composerY)
    if (node && typeof composerY === 'number') node.style.transform = `translateY(${composerY}px)`
    if (!node?.animate || !travelling || still || typeof composerY === 'string' || typeof from === 'string') return setTravelling(false)
    const travel = node.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${composerY}px)` }], springGlideOnCompositor)
    travel.onfinish = () => setTravelling(false)
    return () => {
      if (travel.playState === 'running') caughtAt.current = new DOMMatrix(getComputedStyle(node).transform).m42
      travel.cancel()
    }
  }, [composerY, travelling, still, y])

  return {
    composerRef,
    travelling,
    columnVars: {
      ...(composerHeight != null ? { ['--composer-h' as string]: `${composerHeight}px` } : {}),
      ...(welcomeOffset != null ? { ['--welcome-offset' as string]: `${welcomeOffset}px` } : {}),
    },
    composerStyle: { bottom: 0, y },
  }
}
