'use client'

import { useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { searchFolderOf, searchWithinOf, withSearchWithin, type SearchWithin } from '@/features/search'

export interface SearchWithinChoice {
  within: SearchWithin
  folderId: string | null
  offered: boolean
  choose: (next: SearchWithin) => void
}

export function useSearchWithin(): SearchWithinChoice {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const query = searchParams?.toString() ?? ''
  const params = new URLSearchParams(query)
  const within = searchWithinOf(params)
  const offered = Boolean(params.get('folder')?.trim())

  const choose = useCallback(
    (next: SearchWithin) => {
      const rest = withSearchWithin(new URLSearchParams(query), next).toString()
      router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false })
    },
    [pathname, query, router]
  )

  return { within, folderId: searchFolderOf(params), offered, choose }
}
