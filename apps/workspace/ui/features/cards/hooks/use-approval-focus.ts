'use client'

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const writesHere = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null

const giveBack = (field: RefObject<HTMLElement | null>, section: HTMLElement): void => {
  requestAnimationFrame(() => {
    const free = document.activeElement === document.body || section.contains(document.activeElement)
    if (free) field.current?.focus({ preventScroll: true })
  })
}

/** The panel takes the focus only from the field it stands in for, never onto a button, and gives it back. */
export function useFocusFromField(
  panel: RefObject<HTMLElement | null>,
  field: RefObject<HTMLElement | null>,
  coversField: boolean
): void {
  useLayoutEffect(() => {
    if (!coversField) return
    const section = panel.current
    if (!section) return
    let wasLastHere = false
    const follow = ({ target }: Event): void => {
      wasLastHere = target instanceof Node && section.contains(target)
    }
    document.addEventListener('focusin', follow)
    document.addEventListener('pointerdown', follow)
    if (field.current && document.activeElement === field.current) section.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('focusin', follow)
      document.removeEventListener('pointerdown', follow)
      const wentWithItsButton = wasLastHere && document.activeElement === document.body
      if (!wentWithItsButton && !section.contains(document.activeElement)) return
      if (window.matchMedia?.('(pointer: fine)').matches) giveBack(field, section)
    }
  }, [panel, field, coversField])
}

export function useEscape(panel: RefObject<HTMLElement | null>, onEscape: (() => void) | null): void {
  const latest = useRef(onEscape)
  latest.current = onEscape
  const listens = onEscape !== null
  useEffect(() => {
    if (!listens) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const fromHere = event.target === document.body || (event.target instanceof Node && panel.current?.contains(event.target))
      if (!fromHere || writesHere(event.target)) return
      event.preventDefault()
      latest.current?.()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [listens, panel])
}
