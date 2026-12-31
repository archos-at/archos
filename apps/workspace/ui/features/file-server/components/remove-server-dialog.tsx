'use client'

import type { JSX } from 'react'
import { toast } from 'sonner'
import { removeFileServer } from '@/adapters/api/file-server-client'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { WhatIsKept } from './what-is-kept'

export interface RemoveServerDialogProps {
  server: FileServerView
  open: boolean
  onClose: () => void
  onDone: () => unknown
}

export function RemoveServerDialog({ server, open, onClose, onDone }: RemoveServerDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { id, name, links } = server
  const remove = async (): Promise<void> => {
    try {
      await removeFileServer(id)
    } catch (error) {
      toast.error(t('remove.failed'))
      throw error
    }
    toast.success(t('remove.done', { name }))
    void onDone()
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('remove.title', { name })}
      description={t('remove.description')}
      confirmLabel={t('remove.confirm')}
      cancelLabel={t('remove.cancel')}
      onConfirm={remove}
      confirmTestId="file-server-remove-confirm"
    >
      {links.length > 0 && <p className="mb-2">{t('remove.links', { count: links.length })}</p>}
      <p>{t('remove.stays')}</p>
      <WhatIsKept className="mt-3" />
    </ConfirmDialog>
  )
}
