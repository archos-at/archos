'use client'

import type { ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { DocumentTagsEditor } from '../document-tags-editor'

export interface DocumentTagsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  documentId: string
  name: string
  tags: readonly string[]
  onTagsUpdated?: (documentId: string, tags: string[]) => void
  onCloseAutoFocus?: (event: Event) => void
}

export function DocumentTagsDialog({
  open,
  onOpenChange,
  documentId,
  name,
  tags,
  onTagsUpdated,
  onCloseAutoFocus,
}: DocumentTagsDialogProps): ReactNode {
  const t = useTranslations(filesCopy)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} data-testid="document-tags-dialog">
        <DialogHeader>
          <DialogTitle>{t('preview.tags')}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{name}</DialogDescription>
        </DialogHeader>
        {open && <DocumentTagsEditor fileId={documentId} initialTags={[...tags]} onTagsUpdated={onTagsUpdated} />}
      </DialogContent>
    </Dialog>
  )
}
