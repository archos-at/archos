'use client'

import { type FC } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { researchCopy } from '@/i18n/namespaces/research'

const COPY = {
  file: {
    title: 'deleteModals.file.title',
    unnamed: 'deleteModals.file.thisFile',
    suffix: 'deleteModals.file.suffix',
    confirm: 'deleteModals.file.confirm',
  },
  session: {
    title: 'deleteModals.session.title',
    unnamed: 'deleteModals.session.thisSession',
    suffix: 'deleteModals.lossSuffix',
    confirm: 'deleteModals.session.confirm',
  },
} as const

export interface DeleteConfirmationModalProps {
  what: keyof typeof COPY
  name?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void | Promise<void>
}

export const DeleteConfirmationModal: FC<DeleteConfirmationModalProps> = ({
  what,
  name,
  open,
  onOpenChange,
  onConfirm,
}) => {
  const t = useTranslations(researchCopy)
  const tc = useTranslations(commonCopy)
  const copy = COPY[what]
  const trimmedName = name?.trim()

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone="warning"
      title={t(copy.title)}
      description={
        <>
          {t('deleteModals.aboutToDelete')}{' '}
          {trimmedName ? (
            <span className="font-medium text-foreground">&ldquo;{trimmedName}&rdquo;</span>
          ) : (
            t(copy.unnamed)
          )}
          {t(copy.suffix)}
        </>
      }
      confirmLabel={t(copy.confirm)}
      cancelLabel={tc('actions.cancel')}
      onConfirm={onConfirm}
    >
      <p className="text-sm">{t('deleteModals.cannotReverse')}</p>
    </ConfirmDialog>
  )
}
