'use client'

import type { JSX } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'
import { INBOUND_MAIL_RESTORE_DAYS } from '@/lib/inbound-mail/inbound-mail-vocabulary'
import type { BulkDestination, BulkPlan } from '../lib/completeness'

export function useDestinationLine(): (destination: BulkDestination) => string {
  const t = useTranslations(inboundMailCopy)
  return (destination) =>
    destination.kind === 'folder' && destination.label === ''
      ? t('bulk.destination.root', { count: destination.count })
      : t(`bulk.destination.${destination.kind}`, { label: destination.label, count: destination.count })
}

export function BulkFileConfirmation({
  plan,
  onClose,
  onConfirm,
}: {
  plan: BulkPlan | null
  onClose: () => void
  onConfirm: () => void
}): JSX.Element {
  const t = useTranslations(inboundMailCopy)
  const destinationLine = useDestinationLine()
  return (
    <WhileOpen value={plan}>
      {(asked, open) => (
        <ConfirmDialog
          open={open}
          onOpenChange={(next) => !next && onClose()}
          title={t('bulk.confirmTitle', { count: asked.mails })}
          description={
            <div className="flex flex-col gap-2">
              <p>{t('bulk.confirmSummary', { files: asked.files, texts: asked.texts })}</p>
              <ul className="flex flex-col gap-1" data-testid="bulk-destinations">
                {asked.destinations.map((destination) => (
                  <li key={`${destination.kind}:${destination.label}`} className="[overflow-wrap:anywhere]">
                    {destinationLine(destination)}
                  </li>
                ))}
              </ul>
            </div>
          }
          confirmLabel={t('bulk.confirm')}
          cancelLabel={t('bulk.cancel')}
          onConfirm={onConfirm}
          confirmTestId="bulk-file-confirm"
        />
      )}
    </WhileOpen>
  )
}

export function BulkDismissConfirmation({
  count,
  onOpenChange,
  onConfirm,
}: {
  count: number | null
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
}): JSX.Element {
  const t = useTranslations(inboundMailCopy)
  return (
    <WhileOpen value={count}>
      {(asked, open) => (
        <ConfirmDialog
          open={open}
          onOpenChange={onOpenChange}
          title={t('bulk.dismissTitle', { count: asked })}
          description={t('bulk.dismissText', { days: INBOUND_MAIL_RESTORE_DAYS })}
          confirmLabel={t('bulk.dismissConfirm')}
          cancelLabel={t('bulk.cancel')}
          tone="warning"
          onConfirm={onConfirm}
          confirmTestId="bulk-dismiss-confirm"
        />
      )}
    </WhileOpen>
  )
}
