'use client'

import { useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { clearDocumentLocus } from '../lib/document-locus'

type SelectFolder = (next: string | null, how?: { replace?: boolean }) => void

export function useFolderParam(): readonly [string | null, SelectFolder] {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const selected = searchParams?.get('folder')?.trim() || null

  const select = useCallback<SelectFolder>(
    (next, { replace = false } = {}) => {
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      if (next === null) params.delete('folder')
      else params.set('folder', next)
      if (!replace) {
        params.delete('doc')
        clearDocumentLocus(params)
      }
      const query = params.toString()
      const path = pathname ?? ''
      router[replace ? 'replace' : 'push'](query ? `${path}?${query}` : path, { scroll: false })
    },
    [pathname, router, searchParams]
  )

  return [selected, select] as const
}
