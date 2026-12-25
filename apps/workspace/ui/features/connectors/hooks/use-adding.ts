'use client'

import { useCallback, useState } from 'react'
import type { ConnectorView } from '@/lib/connectors/wire'

export type AddConnectorStart = 'store' | 'form'

export const AGAIN_BECAUSE = { 'registered-app': 'needsApp', key: 'needsKey', 'app-refused': 'appRefused' } as const

/** A connector whose service does not take it the way it was added. */
export interface AddAgain {
  connector: ConnectorView
  because: (typeof AGAIN_BECAUSE)[keyof typeof AGAIN_BECAUSE]
}

export interface Adding {
  isOpen: boolean
  start: AddConnectorStart
  again: AddAgain | null
  /** Counts the openings: each one starts with an empty dialog. */
  attempt: number
  open: (start: AddConnectorStart, again?: AddAgain | null) => void
  close: () => void
}

export function useAdding(): Adding {
  const [adding, setAdding] = useState<Omit<Adding, 'open' | 'close'>>({ isOpen: false, start: 'form', again: null, attempt: 0 })
  const open = useCallback(
    (start: AddConnectorStart, again: AddAgain | null = null): void =>
      setAdding(({ attempt }) => ({ isOpen: true, start, again, attempt: attempt + 1 })),
    [],
  )
  const close = useCallback((): void => setAdding((current) => ({ ...current, isOpen: false })), [])
  return { ...adding, open, close }
}
