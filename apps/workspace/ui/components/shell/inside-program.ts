'use client'

import { useEffect, useSyncExternalStore } from 'react'

const LOOK_EVERY_MS = 250
const LOOK_FOR_MS = 10_000

export const insideTheProgram = (): boolean => typeof window !== 'undefined' && 'CadHost' in window

/** The add-on may hand over its bridge after the page has loaded, and says nothing when it does. */
function untilHandedOver(changed: () => void): () => void {
  const started = Date.now()
  const timer = setInterval(() => {
    if (!insideTheProgram() && Date.now() - started < LOOK_FOR_MS) return
    clearInterval(timer)
    changed()
  }, LOOK_EVERY_MS)
  return () => clearInterval(timer)
}

/** Whether the CAD program shows this page: beside a drawing the menus lead to chats and the connection, and to nothing else. */
export const useInsideProgram = (): boolean => useSyncExternalStore(untilHandedOver, insideTheProgram, () => false)

const linkBesideThePage = (event: MouseEvent): HTMLAnchorElement | null => {
  if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return null
  const link = event.target.closest<HTMLAnchorElement>('a[target="_blank"]')
  return link && link.origin === window.location.origin && !link.hasAttribute('download') ? link : null
}

/** Opens a page of ours in a tab of its own, which inside the program is one of the person's browser. */
export function openBeside(address: string, features = 'noopener'): void {
  const { pathname, search, hash } = new URL(address, window.location.origin)
  if (window.CadHost) void window.CadHost.openInBrowser(`${pathname}${search}${hash}`).catch(() => undefined)
  else window.open(address, '_blank', features)
}

/** The program has no tabs: a page of ours that would open in a second one opens in the person's browser. */
export function useNewTabsInTheBrowser(): void {
  useEffect(() => {
    const open = (event: MouseEvent): void => {
      const link = window.CadHost && linkBesideThePage(event)
      if (!link) return
      event.preventDefault()
      openBeside(link.href)
    }
    document.addEventListener('click', open)
    return () => document.removeEventListener('click', open)
  }, [])
}
