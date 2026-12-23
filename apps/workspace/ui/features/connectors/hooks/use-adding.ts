'use client'

import { useCallback, useState } from 'react'
import type { ConnectorView } from '@/lib/connectors/wire'

export type AddConnectorStart = 'store' | 'form'

export interface Adding {
  isOpen: boolean
  start: AddConnectorStart
  /** A connector whose service wants a registered app: it is added again, with one. */
  again: ConnectorView | null
  /** Counts the openings: each one starts with an empty dialog. */
  attempt: number
  open: (start: AddConnectorStart, again?: ConnectorView | null) => void
  close: () => void
}

export function useAdding(): Adding {
  const [adding, setAdding] = useState<Omit<Adding, 'open' | 'close'>>({ isOpen: false, start: 'form', again: null, attempt: 0 })
  const open = useCallback(
    (start: AddConnectorStart, again: ConnectorView | null = null): void =>
      setAdding(({ attempt }) => ({ isOpen: true, start, again, attempt: attempt + 1 })),
    [],
  )
  const close = useCallback((): void => setAdding((current) => ({ ...current, isOpen: false })), [])
  return { ...adding, open, close }
}
