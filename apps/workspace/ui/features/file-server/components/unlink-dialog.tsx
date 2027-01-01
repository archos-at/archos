'use client'

import type { JSX } from 'react'
import { toast } from 'sonner'
import { unlinkServerFolder } from '@/adapters/api/file-server-client'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { LinkedFolder } from '@/lib/file-server/wire'

export interface UnlinkDialogProps {
  projectId: string
  folder: Pick<LinkedFolder, 'serverId' | 'folder' | 'name'>
  open: boolean
  onClose: () => void
  onUnlinked: (left: readonly LinkedFolder[]) => void
}

export function UnlinkDialog({ projectId, folder, open, onClose, onUnlinked }: UnlinkDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const unlink = async (): Promise<void> => {
    try {
      const { folders } = await unlinkServerFolder(projectId, { serverId: folder.serverId, folder: folder.folder })
      onUnlinked(folders)
      toast.success(t('place.unlinked', { name: folder.name }))
    } catch (error) {
      toast.error(t('place.unlinkFailed'))
      throw error
    }
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      tone="default"
      title={t('place.unlinkTitle', { name: folder.name })}
      description={t('place.unlinkBody')}
      confirmLabel={t('place.unlinkConfirm')}
      cancelLabel={t('place.cancel')}
      onConfirm={unlink}
      confirmTestId="server-folder-unlink-confirm"
    />
  )
}
