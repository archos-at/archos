'use client'

import { type FC } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { researchCopy } from '@/i18n/namespaces/research'

const COPY = {
  file: {
    title: 'deleteModals.file.title',
    named: 'deleteModals.file.named',
    unnamed: 'deleteModals.file.unnamed',
    confirm: 'deleteModals.file.confirm',
  },
  session: {
    title: 'deleteModals.session.title',
    named: 'deleteModals.session.named',
    unnamed: 'deleteModals.session.unnamed',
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
      description={trimmedName ? t(copy.named, { name: trimmedName }) : t(copy.unnamed)}
      confirmLabel={t(copy.confirm)}
      cancelLabel={tc('actions.cancel')}
      onConfirm={onConfirm}
    />
  )
}
