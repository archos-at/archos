import { useMemo, useRef } from 'react'

export function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
}

/** For a focus the app gives back by itself: the ring is for whoever goes on with the keys, not for a finger. */
export const ringForKeys = (): FocusOptions & { readonly focusVisible?: boolean } => (isCoarsePointer() ? { focusVisible: false } : {})

/** Where an overlay opened by a finger puts the focus: a field would bring the keyboard up, which only an overlay for typing wants. */
export type TouchFocus = 'panel' | 'field'

export function focusPanelUnderFinger(event: Event, touchFocus: TouchFocus = 'panel'): void {
  if (touchFocus === 'field') return
  if (event.defaultPrevented || !isCoarsePointer()) return
  event.preventDefault()
  const panel = event.currentTarget
  if (panel instanceof HTMLElement) panel.focus()
}

const TYPING = 'input, textarea, [contenteditable="true"]'

/** What has the focus as an overlay opens. An entry of a menu goes with its menu, so there it is the button of the menu. */
export function openerOfOverlay(focused: Element | null = document.activeElement): HTMLElement | null {
  const menu = focused?.closest('[role="menu"]')
  if (menu) return openerOfOverlay(document.getElementById(menu.getAttribute('aria-labelledby') ?? ''))
  return focused instanceof HTMLElement ? focused : null
}

export function useReturnedFocus(): { noteOpener: (overlay: HTMLElement | null) => void; onOpenAutoFocus: () => void; onCloseAutoFocus: (event: Event) => void } {
  const opener = useRef<HTMLElement | null>(null)
  return useMemo(
    () => ({
      noteOpener: (overlay) => {
        if (overlay) opener.current = openerOfOverlay()
      },
      onOpenAutoFocus: () => {
        opener.current ??= openerOfOverlay()
      },
      onCloseAutoFocus: (event) => {
        if (!event.defaultPrevented) returnLostFocus(opener.current)
        opener.current = null
      },
    }),
    []
  )
}

const LISTED = '[data-roving-item]'

export function returnLostFocus(opener: HTMLElement | null): void {
  const lost = document.activeElement === null || document.activeElement === document.body
  if (!lost || !opener || (isCoarsePointer() && opener.matches(TYPING))) return
  const back = opener.isConnected ? opener : opener.matches(LISTED) ? document.querySelector<HTMLElement>(`${LISTED}[tabindex="0"]`) : null
  back?.focus({ preventScroll: true })
}
