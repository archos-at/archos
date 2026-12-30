'use client'

import type { JSX } from 'react'
import { toast } from 'sonner'
import { disconnectFileServer } from '@/adapters/api/file-server-client'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { WhatIsKept } from './what-is-kept'

export interface DisconnectDialogProps {
  server: FileServerView
  open: boolean
  onClose: () => void
  onDone: () => unknown
}

export function DisconnectDialog({ server, open, onClose, onDone }: DisconnectDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { id, name, links } = server
  const disconnect = async (): Promise<void> => {
    try {
      await disconnectFileServer(id)
    } catch (error) {
      toast.error(t('disconnect.failed'))
      throw error
    }
    toast.success(t('disconnect.done', { name }))
    void onDone()
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      tone="default"
      title={t('disconnect.title', { name })}
      description={t('disconnect.stops')}
      confirmLabel={t('disconnect.confirm')}
      cancelLabel={t('disconnect.cancel')}
      onConfirm={disconnect}
      confirmTestId="file-server-disconnect-confirm"
    >
      {links.length > 0 && <p className="mb-2">{t('disconnect.kept', { count: links.length })}</p>}
      <p>{t('disconnect.stays')}</p>
      <WhatIsKept className="mt-3" />
    </ConfirmDialog>
  )
}
