'use client'

import type { JSX } from 'react'
import { ChevronDown } from 'lucide-react'
import { askFilingPlace } from '@/adapters/api/file-server-client'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'
import { cn } from '@/lib/utils'
import { useLoaded } from '../hooks/use-loaded'
import { folderOf } from '../lib/address'

export interface GoesIntoProps {
  projectId: string
  paths: readonly string[]
  disabled: boolean
  onChoose: () => void
}

/** Says before the copying where the copies will lie; a press picks another folder. */
export function GoesInto({ projectId, paths, disabled, onChoose }: GoesIntoProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const generation = useDocumentsGeneration()
  const from = new Set(paths.map(folderOf))
  const [folder] = from
  const single = from.size === 1
  const { data, problem } = useLoaded(JSON.stringify(['goes-into', projectId, generation, single ? folder : null]), async (signal) => (single ? askFilingPlace(projectId, folder, signal) : null))
  const words = !single ? t('place.goes.several') : !data ? (problem ? t('place.otherFolder') : null) : data.alike ? t('place.goes.asks') : data.folderId === null && !data.isNew ? t('place.goes.top') : t(data.isNew ? 'place.goes.newFolder' : 'place.goes.folder', { folder: data.path })
  if (!words) return null
  return (
    <button
      type="button"
      className={cn('text-meta text-muted-foreground hover:text-foreground rounded-inline touch-target flex max-w-full items-center gap-1 text-left', FOCUS_RING)}
      disabled={disabled}
      onClick={onChoose}
      title={words}
      data-attr="server-selection-choose"
      data-testid="server-goes-into"
    >
      <span className="truncate">{words}</span>
      <ChevronDown className="size-3 shrink-0" aria-hidden />
    </button>
  )
}
