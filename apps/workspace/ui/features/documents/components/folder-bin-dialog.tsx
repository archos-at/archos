'use client'

import type { JSX } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DocumentShelf } from '@/lib/documents/shelf'
import { FolderBinPanel } from './folder-bin-panel'
import { binShelfCopyKey } from './folder-bin-toolbar'

export function FolderBinDialog({
  shelf,
  open,
  onOpenChange,
}: {
  shelf: DocumentShelf
  open: boolean
  onOpenChange: (open: boolean) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(80dvh,44rem)] overflow-y-auto sm:max-w-3xl" data-testid="folder-bin-dialog">
        <DialogHeader>
          <DialogTitle>{t('bin.title')}</DialogTitle>
          <DialogDescription>{t(binShelfCopyKey(shelf, 'dialogDescription'))}</DialogDescription>
        </DialogHeader>
        {open && <FolderBinPanel shelf={shelf} inDialog />}
      </DialogContent>
    </Dialog>
  )
}
