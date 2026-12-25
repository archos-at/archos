import type { KeyboardEvent } from 'react'
import { typing } from '@/components/ui/typing-target'

export type StepDirection = 'previous' | 'next'

const PAGES = '[data-page-keys]'

function scrollsSideways(target: Element, panel: Element): boolean {
  for (let node: Element | null = target; node && node !== panel; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
  }
  return false
}

export function stepOfKey(event: KeyboardEvent<HTMLElement>): StepDirection | null {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return null
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null
  const { target, currentTarget } = event
  if (!(target instanceof Element) || !currentTarget.contains(target)) return null
  if (typing(target) || scrollsSideways(target, currentTarget)) return null
  return event.key === 'ArrowLeft' ? 'previous' : 'next'
}

/** Hands the key to the document's pages first when the focus is outside them; true when they took it. */
export function pagesTakeKey(event: KeyboardEvent<HTMLElement>): boolean {
  const pages = event.currentTarget.querySelector(PAGES)
  if (!pages || (event.target instanceof Node && pages.contains(event.target))) return false
  return !pages.dispatchEvent(new window.KeyboardEvent('keydown', { key: event.key, bubbles: true, cancelable: true }))
}
