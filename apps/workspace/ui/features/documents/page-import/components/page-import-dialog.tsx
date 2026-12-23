'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { PageView } from '@/lib/pages/page-wire'
import type { PageImport } from '../hooks/use-page-import'
import { ChooseExport, ReadingExport } from './choose-export'
import { ImportDone } from './import-done'
import { ImportOffer } from './import-offer'
import { ImportRunning } from './import-running'
import { OtherFormat } from './other-format'

export interface PageImportDialogProps {
  readonly pageImport: PageImport
  readonly onUploadAsFiles: (files: File[], folderId: string | null) => void
  readonly onOpenPage: (page: PageView) => void
}

export function PageImportDialog({ pageImport, onUploadAsFiles, onOpenPage }: PageImportDialogProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const contentRef = useRef<HTMLDivElement>(null)
  const { step, open, folder, folderId } = pageImport
  const place = folder?.name ?? t('folders.allFiles')
  const mayClose = step.kind !== 'running' && step.kind !== 'reading'
  const pick = (file: File) =>
    void pageImport.pick(file).then((files) => {
      if (files.length > 0) onUploadAsFiles(files, folderId)
    })

  return (
    <Dialog open={open} onOpenChange={(next) => !next && mayClose && pageImport.close()}>
      <DialogContent
        ref={contentRef}
        className="flex flex-col gap-0 overflow-hidden p-0 outline-none! max-sm:px-0 sm:max-w-xl"
        showCloseButton={mayClose}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          contentRef.current?.focus()
        }}
        aria-busy={!mayClose || undefined}
        data-testid="page-import-dialog"
        data-step={step.kind}
      >
        {step.kind === 'choose' && <ChooseExport place={place} problem={step.problem} onPick={pick} />}
        {step.kind === 'reading' && <ReadingExport />}
        {step.kind === 'otherFormat' && <OtherFormat format={step.format} onUploadAsFiles={pageImport.uploadAsFiles} onClose={pageImport.close} />}
        {step.kind === 'offer' && <ImportOffer step={step} place={place} pageImport={pageImport} />}
        {step.kind === 'running' && <ImportRunning step={step} onStop={pageImport.stop} />}
        {step.kind === 'done' && <ImportDone result={step.result} place={place} onOpenPage={onOpenPage} onClose={pageImport.close} />}
      </DialogContent>
    </Dialog>
  )
}
