'use client'

import { createContext, useCallback, useContext, useMemo, type JSX, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

import { searchReturnPath, withSearchOrigin, type HitReturn } from '../lib/search-hrefs'

const SearchReturnContext = createContext<HitReturn>({})

export function SearchReturnProvider({ children }: { children: ReactNode }): JSX.Element {
  const pathname = usePathname() ?? ''
  const query = useSearchParams()?.toString() ?? ''
  const value = useMemo<HitReturn>(() => ({ back: pathname ? searchReturnPath(pathname, query) : null }), [pathname, query])
  return <SearchReturnContext.Provider value={value}>{children}</SearchReturnContext.Provider>
}

export function useSearchReturn(): HitReturn {
  return useContext(SearchReturnContext)
}

export function useSearchPageLink(): (href: string) => string {
  const pathname = usePathname() ?? ''
  const query = useSearchParams()?.toString() ?? ''
  return useCallback((href: string) => withSearchOrigin(href, { pathname, search: query ? `?${query}` : '' }), [pathname, query])
}
