'use client'

import { useEffect, type JSX, type ReactNode } from 'react'
import { keepOutsideTapsFromThePage } from './outside-tap'

export function PageBehind({ children }: { children: ReactNode }): JSX.Element {
  useEffect(() => keepOutsideTapsFromThePage(window), [])
  return <div data-page-behind>{children}</div>
}
