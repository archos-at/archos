'use client'

import { useCallback, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useStableCallback } from '@/hooks/use-stable-callback'
import type { FileItem } from '../file-types'
import { documentInFolderHref } from '../lib/search-scope'

export interface ShowInFolder {
  offeredFor: (file: Pick<FileItem, 'folderId'>) => boolean
  open: (file: Pick<FileItem, 'id' | 'folderId'>) => void
}

export function useShowInFolder({
  searching,
  currentFolderId,
  foldersKnown,
  clearSearch,
}: {
  searching: boolean
  currentFolderId: string | null
  foldersKnown: boolean
  clearSearch: () => void
}): ShowInFolder {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const query = searchParams?.toString() ?? ''

  const offeredFor = useCallback(
    (file: Pick<FileItem, 'folderId'>) => foldersKnown && (searching || (file.folderId ?? null) !== currentFolderId),
    [foldersKnown, searching, currentFolderId]
  )
  const open = useStableCallback((file: Pick<FileItem, 'id' | 'folderId'>) => {
    clearSearch()
    router.push(documentInFolderHref(pathname, query, file), { scroll: false })
  })
  return useMemo(() => ({ offeredFor, open }), [offeredFor, open])
}
