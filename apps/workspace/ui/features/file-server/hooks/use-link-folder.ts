'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { linkServerFolder, unlinkServerFolder } from '@/adapters/api/file-server-client'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FolderToLink, LinkedFolder } from '@/lib/file-server/wire'
import { forgetLikelyFolders } from './use-likely-folder'
import { heldIn, useWholeFolder, type AskingWholeFolder } from './use-whole-folder'

export interface LinkingOne {
  /** The folder that is being linked now. */
  busy: string | null
  link: (serverId: string, folder: Pick<FolderToLink, 'folder' | 'name'>, replaces?: string) => Promise<'linked' | 'look-inside' | 'not-linked'>
  whole: AskingWholeFolder
}

/** Links one folder to a project and offers to take that back, since it is seen by everybody in the project from then on. */
export function useLinkFolder(project: { id: string; name: string }, onChanged: (now: readonly LinkedFolder[]) => void, askedBy: readonly string[] = []): LinkingOne {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const projectId = project.id
  const [busy, setBusy] = useState<string | null>(null)
  const whole = useWholeFolder()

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
      const wanted = { serverId, folder: folder.folder, replaces }
      const asked = await linkServerFolder(projectId, wanted).catch(async (error: unknown) => {
        const held = heldIn(error)
        if (!held) throw error
        const answer = await whole.ask({ folder: folder.folder, project: { ...project, isNew: false }, held })
        return answer === 'open' ? linkServerFolder(projectId, { ...wanted, confirmed: true }) : answer
      })
      if (typeof asked === 'string') return asked === 'look-inside' ? asked : 'not-linked'
      const { folders } = asked
      forgetLikelyFolders()
      onChanged(folders)
      const told = askedBy.length > 0 && t('linking.told', { names: new Intl.ListFormat(locale, { type: 'conjunction' }).format(askedBy), count: askedBy.length })
      toast.success([t('linking.done', { name: folder.name }), told].filter(Boolean).join(' '), replaces ? undefined : { action: { label: t('linking.undo'), onClick: () => void undo(serverId, folder) } })
      return 'linked'
    } catch {
      toast.error(t('linking.failed'))
      return 'not-linked'
    } finally {
      setBusy(null)
    }
  }
  return { busy, link, whole }
}
