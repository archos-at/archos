'use client'

import { createContext, useCallback, useContext, useEffect, useState, type JSX, type ReactNode } from 'react'
import { create } from 'zustand'
import { OFFER_ENDED_KEY } from '@/lib/cad/setup-wire'
import { patchUserPreferences } from '@/lib/user-preferences/client'
import { useThisComputer } from './use-this-computer'

const OfferedContext = createContext(false)
const AvailableContext = createContext(false)

/** Ended on this page before the server has said so: the person said no, or a computer is connected. */
export const useOfferStore = create<{ ended: boolean }>()(() => ({ ended: false }))

export const CadOfferProvider = ({ offered, available = false, children }: { offered: boolean; available?: boolean; children: ReactNode }): JSX.Element => (
  <AvailableContext.Provider value={available}>
    <OfferedContext.Provider value={offered}>{children}</OfferedContext.Provider>
  </AvailableContext.Provider>
)

/** The office has it, so its page is worth a way in, whatever this person said to the offer. */
export const useCadAvailable = (): boolean => useContext(AvailableContext)

/** Only where it helps: not to a connected person, not inside the program, not on a phone or tablet. */
export function useCadOffered(): boolean {
  const offered = useContext(OfferedContext)
  const ended = useOfferStore((state) => state.ended)
  const computer = useThisComputer()
  const [inside, setInside] = useState(true)
  useEffect(() => setInside(window.CadHost !== undefined), [])
  return offered && !ended && !inside && computer !== null && computer !== 'handheld'
}

export function useEndOffer(): () => void {
  return useCallback(() => {
    useOfferStore.setState({ ended: true })
    void patchUserPreferences({ [OFFER_ENDED_KEY]: new Date().toISOString() })
  }, [])
}
