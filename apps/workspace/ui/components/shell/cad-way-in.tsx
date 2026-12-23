'use client'

import { createContext, useContext, type JSX, type ReactNode } from 'react'
import { CAD_PAGE_PATH, OWN_COMPUTERS_PATH } from './landing'

const WayInContext = createContext(false)

/** The office has the program, so its page is worth a way in, whatever this person said to the offer. */
export const CadWayIn = ({ open, children }: { open: boolean; children: ReactNode }): JSX.Element => (
  <WayInContext.Provider value={open}>{children}</WayInContext.Provider>
)

export const useCadWayIn = (): boolean => useContext(WayInContext)

/** Inside the program its page is the door a person already came through; what they look for there stands in their profile. */
export const cadPagePath = (): string => (typeof window !== 'undefined' && 'CadHost' in window ? OWN_COMPUTERS_PATH : CAD_PAGE_PATH)
