'use client'

import { createContext, useContext, type JSX, type ReactNode } from 'react'

const WayInContext = createContext(false)

/** The office has the program, so its page is worth a way in, whatever this person said to the offer. */
export const CadWayIn = ({ open, children }: { open: boolean; children: ReactNode }): JSX.Element => (
  <WayInContext.Provider value={open}>{children}</WayInContext.Provider>
)

export const useCadWayIn = (): boolean => useContext(WayInContext)
