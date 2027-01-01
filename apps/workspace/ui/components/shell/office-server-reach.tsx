'use client'

import { createContext, useContext, type JSX, type ReactNode } from 'react'

const ReachContext = createContext(true)

/** Whether this office can have its own file server linked: where it cannot, nothing asks for it. */
export const OfficeServerReach = ({ open, children }: { open: boolean; children: ReactNode }): JSX.Element => (
  <ReachContext.Provider value={open}>{children}</ReachContext.Provider>
)

export const useOfficeServerReach = (): boolean => useContext(ReachContext)
