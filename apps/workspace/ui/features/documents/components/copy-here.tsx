'use client'

import { useMemo, type ReactNode } from 'react'
import { copyTargetOfShelf } from '../lib/copy-shelf'
import { mayWritePages, type FileShelf } from '../lib/file-shelf'
import { CopyHereContext, type CopyHere } from './copy-picker-sheet'

export function CopyHereProvider({ shelf, children }: { shelf: Pick<FileShelf, 'source' | 'projectId' | 'canManage'>; children: ReactNode }): ReactNode {
  const { source, projectId, canManage } = shelf
  const here = useMemo<CopyHere | null>(() => {
    const target = copyTargetOfShelf({ source, projectId })
    return target ? { target, takes: canManage ? 'everything' : mayWritePages({ source, canManage }) ? 'pages' : 'nothing' } : null
  }, [source, projectId, canManage])
  return <CopyHereContext.Provider value={here}>{children}</CopyHereContext.Provider>
}
