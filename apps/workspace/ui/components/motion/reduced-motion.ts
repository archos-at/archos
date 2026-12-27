'use client'

import { useSyncExternalStore } from 'react'

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

let reducedMotionList: { list: MediaQueryList; from: typeof window.matchMedia } | null = null

function reducedMotionQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  if (reducedMotionList?.from !== window.matchMedia) {
    reducedMotionList = { list: window.matchMedia(REDUCED_MOTION_QUERY), from: window.matchMedia }
  }
  return reducedMotionList.list
}

export function prefersReducedMotion(): boolean {
  return reducedMotionQuery()?.matches ?? false
}

function subscribeReducedMotion(onChange: () => void): () => void {
  const mql = reducedMotionQuery()
  if (!mql) return () => {}
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false)
}

/** The `behavior` of a scroll the app makes for the reader: it travels, or it is there at once under reduced motion. */
export function scrollTravel(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}
