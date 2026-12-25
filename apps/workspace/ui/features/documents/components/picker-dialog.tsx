'use client'

import type { JSX, ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { insideNewFolderForm } from './folder-picker-create'

export interface PickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  onCloseAutoFocus?: (event: Event) => void
  children: ReactNode
}

export function PickerDialog({ open, onOpenChange, title, description, onCloseAutoFocus, children }: PickerDialogProps): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-3"
        closeLabel={t('picker.close')}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (insideNewFolderForm(event.target)) event.preventDefault()
        }}
        data-testid="folder-picker"
      >
        <DialogHeader>
          <DialogTitle className="pr-10 text-base leading-snug">{title}</DialogTitle>
          <DialogDescription className="sr-only">{description ?? t('picker.description')}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
