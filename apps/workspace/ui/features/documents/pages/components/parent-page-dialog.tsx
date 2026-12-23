'use client'

import type { JSX } from 'react'
import dynamic from 'next/dynamic'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import type { ParentPage } from '../hooks/use-page-actions'

const PagePicker = dynamic(() => import('./page-picker').then((module) => module.PagePicker), {
  ssr: false,
  loading: () => <div className="h-32" aria-busy="true" />,
})

export interface ParentPageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  shelf: CopyTarget
  except: ReadonlySet<string>
  onPick: (parent: ParentPage) => void
  onCloseAutoFocus?: (event: Event) => void
}

export function ParentPageDialog({ open, onOpenChange, title, shelf, except, onPick, onCloseAutoFocus }: ParentPageDialogProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tFiles = useTranslations(filesCopy)
  const heading = t('own.moveIntoTitle', { title })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3" closeLabel={tFiles('picker.close')} onCloseAutoFocus={onCloseAutoFocus} data-testid="parent-page-dialog">
        <DialogHeader>
          <DialogTitle className="pr-10 text-base leading-snug">{heading}</DialogTitle>
          <DialogDescription className="sr-only">{t('own.moveIntoHint')}</DialogDescription>
        </DialogHeader>
        <PagePicker
          label={heading}
          shelf={shelf}
          except={except}
          onPick={(page) => {
            onOpenChange(false)
            onPick({ id: page.id, title: page.title })
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
