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
