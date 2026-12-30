'use client'

import type { JSX } from 'react'
import { askFilingPlace } from '@/adapters/api/file-server-client'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'
import { useLoaded } from '../hooks/use-loaded'
import { folderOf } from '../lib/address'

/** Says before the copying where the copies will lie. Says nothing while that is not known. */
export function GoesInto({ projectId, paths }: { projectId: string; paths: readonly string[] }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const generation = useDocumentsGeneration()
  const from = new Set(paths.map(folderOf))
  const [folder] = from
  const single = from.size === 1
  const { data } = useLoaded(JSON.stringify(['goes-into', projectId, generation, single ? folder : null]), async (signal) => (single ? askFilingPlace(projectId, folder, signal) : null))
  const words = !single ? t('place.goes.several') : !data ? null : data.alike ? t('place.goes.asks', { folder: data.alike.path }) : data.folderId === null && !data.isNew ? t('place.goes.top') : t(data.isNew ? 'place.goes.newFolder' : 'place.goes.folder', { folder: data.path })
  if (!words) return null
  return (
    <p className="text-meta text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" title={words} data-testid="server-goes-into">
      {words}
    </p>
  )
}
