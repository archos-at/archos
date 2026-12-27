'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { LONGER_THAN_ANY_EXIT_MS } from '@/components/ui/while-open'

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
    if (opened !== null) return
    const land = (): void => (element.querySelector<HTMLElement>(`a[data-decision="${CSS.escape(left ?? '')}"]`) ?? element).focus({ preventScroll: true })
    if (!(document.activeElement instanceof HTMLInputElement)) land()
    const onceClosed = window.setTimeout(() => document.activeElement === document.body && land(), LONGER_THAN_ANY_EXIT_MS)
    return () => window.clearTimeout(onceClosed)
  }, [opened])
  return scroller
}
