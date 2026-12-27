'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { scrollTravel } from '@/components/motion/reduced-motion'

export interface InPageAnchorProps {
  href: string
  children: ReactNode
}

export type InPageAnchorRenderer = (props: InPageAnchorProps) => ReactNode

const InPageAnchorContext = createContext<InPageAnchorRenderer | null>(null)

export const InPageAnchorProvider = ({
  render,
  children,
}: {
  render: InPageAnchorRenderer
  children: ReactNode
}) => <InPageAnchorContext.Provider value={render}>{children}</InPageAnchorContext.Provider>

export const useInPageAnchorRenderer = (): InPageAnchorRenderer | null =>
  useContext(InPageAnchorContext)

export const scrollToAnchor = (id: string): void => {
  const element = document.getElementById(id)
  if (!element) return
  element.scrollIntoView({
    behavior: scrollTravel(),
    block: 'start',
  })
}
