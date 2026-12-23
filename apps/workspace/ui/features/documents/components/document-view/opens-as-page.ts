import { useCallback, useState } from 'react'
import { isPage } from '@/lib/pages/page-document'
import type { FileItem } from '../project-file-workspace'

export function useOpensAsPage(file: FileItem, isReadable: boolean): { opensAsPage: boolean; showAsText: () => void } {
  const [notAPage, setNotAPage] = useState<string | null>(null)
  const showAsText = useCallback(() => setNotAPage(file.id), [file.id])
  return { opensAsPage: isReadable && notAPage !== file.id && !file.mailThread && isPage(file), showAsText }
}
