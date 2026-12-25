'use client'

import type { JSX, ReactNode } from 'react'
import { useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'

import type { SectionPlace } from './section-place'

const usePhoneBarSlot = create<{ slot: HTMLElement | null }>(() => ({ slot: null }))

const setSlot = (slot: HTMLElement | null): void => usePhoneBarSlot.setState({ slot })

export function PhoneBarActionsSlot(): JSX.Element {
  return <div ref={setSlot} className="pointer-events-auto flex shrink-0 items-center gap-0.5 empty:hidden" data-testid="phone-bar-actions" />
}

/** A page's own actions beside its title, which on a phone stands in the bar. Without a bar they stay where they are. */
export function PhoneBarActions({ children }: { children: ReactNode }): ReactNode {
  const slot = usePhoneBarSlot((state) => state.slot)
  return slot ? createPortal(children, slot) : children
}

const usePlaceInBar = create<{ place: SectionPlace | null }>(() => ({ place: null }))

export const usePhoneBarPlace = (): SectionPlace | null => usePlaceInBar((state) => state.place)

/** An opened folder is the page on a phone: the bar takes its name, the way up and the levels above it. */
export function PhoneBarPlace({ place }: { place: SectionPlace }): null {
  useLayoutEffect(() => {
    usePlaceInBar.setState({ place })
    return () => usePlaceInBar.setState((state) => (state.place === place ? { place: null } : state))
  }, [place])
  return null
}
