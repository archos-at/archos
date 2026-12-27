'use client'

import { createContext, useContext } from 'react'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { PRESSES_META_KEY } from '@/lib/agent-api/records-meta'

const Presses = createContext(true)

export const PressesProvider = Presses.Provider

export const pressesIn = (result: CallToolResult | null): boolean => result?._meta?.[PRESSES_META_KEY] !== false

/** Whether the person can change something from here, or only look: the server says so with the result. */
export const usePresses = (): boolean => useContext(Presses)
