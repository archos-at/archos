'use client'

import type { JSX } from 'react'
import { toast } from 'sonner'
import { disconnectFileServer } from '@/adapters/api/file-server-client'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'

export interface DisconnectDialogProps {
  server: FileServerView
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => unknown
}

export function DisconnectDialog({ server, open, onOpenChange, onDone }: DisconnectDialogProps): JSX.Element {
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
      onOpenChange={onOpenChange}
      title={t('disconnect.title', { name })}
      description={[t('disconnect.stops'), ...(links.length > 0 ? [t('disconnect.links', { count: links.length })] : [])].join(' ')}
      confirmLabel={t('disconnect.confirm')}
      cancelLabel={t('disconnect.cancel')}
      onConfirm={disconnect}
      confirmTestId="file-server-disconnect-confirm"
    >
      <p>{t('disconnect.stays')}</p>
      <p className="mt-2">{t('disconnect.after')}</p>
    </ConfirmDialog>
  )
}
