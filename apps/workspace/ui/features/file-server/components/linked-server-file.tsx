'use client'

import { useEffect, type JSX } from 'react'
import { toast } from 'sonner'
import { findServerFile, listLinkedFolders } from '@/adapters/api/file-server-client'
import { locusOfAddress, NameConflictDialog } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { useDownload } from '../hooks/use-download'
import { useKeep } from '../hooks/use-keep'
import { useLoaded } from '../hooks/use-loaded'
import { lastStep, type LinkedServerFile as Linked } from '../lib/address'
import { standingOf } from '../lib/keeping'
import { opensHere } from '../lib/shown'
import { ProgramFile } from './program-file'
import { ServerFileViewer } from './server-file-viewer'

export interface LinkedServerFileProps {
  linked: Linked
  open: boolean
  onClose: () => void
  /** The file cannot be shown here: its folder says why, and where it is now. */
  onNotThere: () => void
}

/** A file of the office's server over what is on screen, where a link to it was followed. */
export function LinkedServerFile({ linked: { projectId, path, pointed }, open, onClose, onNotThere }: LinkedServerFileProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { data, problem } = useLoaded(JSON.stringify(['linked file', projectId, path]), async (signal) => {
    const [entry, { mayKeep }] = await Promise.all([findServerFile(projectId, path, signal), listLinkedFolders(projectId, signal)])
    return { entry, mayKeep }
  })
  const keeping = useKeep(projectId)
  const mark = locusOfAddress(pointed)
  const download = useDownload(projectId)
  const notThere = open && (problem !== null || data?.entry === null)
  useEffect(() => {
    if (notThere) onNotThere()
  }, [notThere, onNotThere])
  const entry = data?.entry ?? null
  const shown = { projectId, path, open, standing: entry && standingOf(entry, data?.mayKeep ? keeping : null), onDownload: () => download(path), onClose }
  return (
    <>
      {opensHere(path) ? (
        <ServerFileViewer
          {...shown}
          steps={null}
          mark={mark}
          onFailed={() => {
            onClose()
            toast.error(t('place.openFailed', { name: lastStep(path) }))
          }}
        />
      ) : (
        <ProgramFile {...shown} entry={entry} passage={mark.highlight} />
      )}
      <NameConflictDialog prompt={keeping.conflicts} />
    </>
  )
}
