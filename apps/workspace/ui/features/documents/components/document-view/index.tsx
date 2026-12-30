'use client'

import type { JSX } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DOCUMENT_FRAME_ROOT, DOCUMENT_HEADER_ICON, DOCUMENT_HEADER_NAME, DocumentHeader } from '@/components/ui/document-frame'
import { Spinner } from '@/components/ui/spinner'
import { onDemand } from '@/components/ui/on-demand'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { documentTitle } from '@/lib/documents/display-name'
import type { DocumentViewHostProps } from './document-view'

export type { DocumentViewHandle } from './document-view'

export const DocumentView = onDemand<DocumentViewHostProps>(
  () => import('./document-view').then((module) => module.DocumentView),
  DocumentOpening
)

function DocumentOpening({ file, placeLabel, onClose }: DocumentViewHostProps): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <div data-testid="document-opening" className={DOCUMENT_FRAME_ROOT}>
      <DocumentHeader>
        {placeLabel && onClose && (
          <Button
            variant="ghost"
            size="icon"
            className={DOCUMENT_HEADER_ICON}
            onClick={onClose}
            aria-label={t('preview.view.back', { place: placeLabel })}
            data-testid="document-view-back"
          >
            <ArrowLeft className="size-4" aria-hidden />
          </Button>
        )}
        <h2 className={`${DOCUMENT_HEADER_NAME} flex-1`}>{documentTitle(file)}</h2>
        {!placeLabel && onClose && (
          <Button
            variant="ghost"
            size="icon"
            className={DOCUMENT_HEADER_ICON}
            onClick={onClose}
            aria-label={t('preview.closePreview')}
            data-testid="document-view-close"
          >
            <X className="size-4" aria-hidden />
          </Button>
        )}
      </DocumentHeader>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Spinner />
      </div>
    </div>
  )
}
