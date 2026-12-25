'use client'

import { useEffect, type Dispatch, type SetStateAction } from 'react'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { documentTitle } from '@/lib/documents/display-name'
import { PAGE_EXTENSION } from '@/lib/pages/page-document'
import { isPageFile } from '../document-kind'
import type { FileItem } from '../file-types'
import { listedAgain, startedPageWatchedOn, useNewPagesLeft } from '../lib/new-pages-left'
import { typedOn, typedTextSaved } from '../pages/lib/open-pages'
import { useFilePreviewStore } from '../stores/file-preview-store'

/** What a person wrote on a page stands in the listing the moment they are back in it. */
export function usePagesLeft({
  openId,
  setFiles,
  reload,
}: {
  openId: string | null
  setFiles: Dispatch<SetStateAction<FileItem[]>>
  reload: () => Promise<void>
}): void {
  const left = useStableCallback(async (page: FileItem): Promise<void> => {
    const { title } = typedOn(page.id)
    const saved = typedTextSaved(page.id)
    if (title && title !== documentTitle(page)) {
      const named = { displayName: `${title}${PAGE_EXTENSION}`, editedAt: new Date().toISOString() }
      setFiles((files) => files.map((file) => (file.id === page.id ? { ...file, ...named } : file)))
    }
    await saved.catch(() => undefined)
    await reload()
  })
  useEffect(
    () =>
      useFilePreviewStore.subscribe(({ file }, { file: before }) => {
        if (before && before.id !== file?.id && isPageFile(before)) void left(before)
      }),
    [left]
  )

  const watchedOn = useStableCallback(() => startedPageWatchedOn(openId))
  useEffect(() => watchedOn(), [watchedOn])

  const leaving = useNewPagesLeft((state) => state.leaving)
  const takenOut = useStableCallback(async (binned: string[]): Promise<void> => {
    setFiles((files) => files.filter((file) => !binned.includes(file.id)))
    await reload()
    listedAgain(binned)
  })
  useEffect(() => {
    const binned = [...leaving].flatMap(([id, state]) => (state === 'binned' ? [id] : []))
    if (binned.length > 0) void takenOut(binned)
  }, [leaving, takenOut])
}
