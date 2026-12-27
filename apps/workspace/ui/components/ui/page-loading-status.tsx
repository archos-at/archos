'use client'

import { use, useState, type JSX, type ReactNode } from 'react'
import { useOffline } from 'next/offline'

const untilThePageArrives = new Promise<never>(() => {})

export function PageLoadingStatus({ children }: { children: ReactNode }): JSX.Element {
  const unreachable = useOffline()
  const [keepsOpenPage] = useState(unreachable)
  if (keepsOpenPage) use(untilThePageArrives)
  return (
    <span className="sr-only" role="status">
      {children}
    </span>
  )
}
