'use client'

import type { JSX, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'

const usePhoneBarSlot = create<{ slot: HTMLElement | null }>(() => ({ slot: null }))

const setSlot = (slot: HTMLElement | null): void => usePhoneBarSlot.setState({ slot })

export function PhoneBarActionsSlot(): JSX.Element {
  return <div ref={setSlot} className="pointer-events-auto flex shrink-0 items-center gap-2 empty:hidden" data-testid="phone-bar-actions" />
}

/** A page's own actions beside its title, which on a phone stands in the bar. Without a bar they stay where they are. */
export function PhoneBarActions({ children }: { children: ReactNode }): ReactNode {
  const slot = usePhoneBarSlot((state) => state.slot)
  return slot ? createPortal(children, slot) : children
}
