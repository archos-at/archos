'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { linkServerFolder, unlinkServerFolder } from '@/adapters/api/file-server-client'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderToLink, LinkedFolder } from '@/lib/file-server/wire'
import { forgetLikelyFolders } from './use-likely-folder'

export interface LinkingOne {
  /** The folder that is being linked now. */
  busy: string | null
  link: (serverId: string, folder: Pick<FolderToLink, 'folder' | 'name'>, replaces?: string) => Promise<boolean>
}

/** Links one folder to a project and offers to take that back, since it is seen by everybody in the project from then on. */
export function useLinkFolder(projectId: string, onChanged: (now: readonly LinkedFolder[]) => void): LinkingOne {
  const t = useTranslations(fileServerCopy)
  const [busy, setBusy] = useState<string | null>(null)

  const undo = async (serverId: string, { folder, name }: Pick<FolderToLink, 'folder' | 'name'>): Promise<void> => {
    try {
      onChanged((await unlinkServerFolder(projectId, { serverId, folder })).folders)
      forgetLikelyFolders()
      toast.success(t('linking.undone', { name }))
    } catch {
      toast.error(t('place.unlinkFailed'))
    }
  }
  const link: LinkingOne['link'] = async (serverId, folder, replaces) => {
    setBusy(folder.folder)
    try {
      const { folders } = await linkServerFolder(projectId, { serverId, folder: folder.folder, replaces })
      forgetLikelyFolders()
      onChanged(folders)
      toast.success(t('linking.done', { name: folder.name }), replaces ? undefined : { action: { label: t('linking.undo'), onClick: () => void undo(serverId, folder) } })
      return true
    } catch {
      toast.error(t('linking.failed'))
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, link }
}
