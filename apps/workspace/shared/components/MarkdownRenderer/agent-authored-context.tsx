'use client'

import { createContext, useContext, type ReactNode } from 'react'

const AgentAuthoredContext = createContext(false)

export function AgentAuthoredMarkdown({ children }: { children: ReactNode }) {
  return <AgentAuthoredContext.Provider value>{children}</AgentAuthoredContext.Provider>
}

export const useAgentAuthoredMarkdown = (): boolean => useContext(AgentAuthoredContext)
