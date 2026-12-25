'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Opening a decision starts its page at the top. Going back finds the list where it was, with the focus on the same row. */
export function usePageTurns(opened: string | null): RefObject<HTMLDivElement | null> {
  const scroller = useRef<HTMLDivElement>(null)
  const list = useRef(0)
  const before = useRef(opened)
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const remember = (): void => {
      if (before.current === null) list.current = element.scrollTop
    }
    element.addEventListener('scroll', remember, { passive: true })
    return () => element.removeEventListener('scroll', remember)
  }, [])
  useLayoutEffect(() => {
    const left = before.current
    if (left === opened) return
    before.current = opened
    const element = scroller.current
    if (!element) return
    element.scrollTop = opened === null ? list.current : 0
    if (opened === null && !(document.activeElement instanceof HTMLInputElement)) element.querySelector<HTMLElement>(`a[data-decision="${CSS.escape(left ?? '')}"]`)?.focus({ preventScroll: true })
  }, [opened])
  return scroller
}
