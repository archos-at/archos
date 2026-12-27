'use client'

import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'

export interface InternalLinkProps {
  href: string
  children: ReactNode
}

export type InternalLinkRenderer = (props: InternalLinkProps) => ReactNode

const InternalLinkContext = createContext<InternalLinkRenderer | null>(null)

export const InternalLinkProvider = ({
  render,
  children,
}: {
  render: InternalLinkRenderer
  children: ReactNode
}) => <InternalLinkContext.Provider value={render}>{children}</InternalLinkContext.Provider>

export const useInternalLinkRenderer = (): InternalLinkRenderer | null =>
  useContext(InternalLinkContext)

export const isInternalHref = (href: string | undefined): href is string =>
  typeof href === 'string' && href.startsWith('/') && !href.startsWith('//')

const IN_THE_APP = /^\/app(?:[/?#]|$)/

export function inAppPath(href: string | undefined, origin: string | null): string | null {
  if (isInternalHref(href)) return href
  if (!href || !origin || !URL.canParse(href)) return null
  const url = new URL(href)
  return url.origin === origin && IN_THE_APP.test(url.pathname) ? `${url.pathname}${url.search}${url.hash}` : null
}

const neverChanges = (): (() => void) => () => undefined

export const useAppOrigin = (): string | null =>
  useSyncExternalStore(
    neverChanges,
    () => window.location.origin,
    () => null
  )
