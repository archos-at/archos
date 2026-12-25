'use client'

import { useRef, type JSX } from 'react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { removeConnector } from '@/adapters/api/connectors-client'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import type { ConnectorView } from '@/lib/connectors/wire'

export interface RemoveConnectorDialogProps {
  connector: ConnectorView
  open: boolean
  onOpenChange: (open: boolean) => void
  onRemoved: () => void
  /** Takes the focus once the connector is gone, and with it the button that opened this. */
  focusAfterwards: () => void
}

export function RemoveConnectorDialog({ connector, open, onOpenChange, onRemoved, focusAfterwards }: RemoveConnectorDialogProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const removed = useRef(false)
  const { id, name, forOffice } = connector

  const remove = async (): Promise<void> => {
    try {
      await removeConnector(id)
    } catch (error) {
      const alreadyGone = error instanceof ApiRequestError && error.status === 404
      if (!alreadyGone) {
        toast.error(t('errors.remove'))
        throw error
      }
    }
    removed.current = true
    toast.success(t('removed', { name }))
    onRemoved()
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('removeConfirm.title', { name })}
      description={t(forOffice ? 'removeConfirm.office' : 'removeConfirm.mine')}
      confirmLabel={t('removeConfirm.confirm')}
      cancelLabel={t('removeConfirm.cancel')}
      onConfirm={remove}
      onCloseAutoFocus={(event) => {
        if (!removed.current) return
        event.preventDefault()
        focusAfterwards()
      }}
      confirmTestId="connector-remove-confirm"
    />
  )
}
