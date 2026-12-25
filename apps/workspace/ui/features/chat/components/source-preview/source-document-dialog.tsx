'use client'

import { useEffect, useRef, type FC } from 'react'
import { capturePosthog } from '@/lib/analytics/posthog'
import { citedAndOpenedPage, type CitationRef } from '../../lib/citations'
import { CitationLawTextDialog } from './citation-law-text-dialog'
import { useCitationDownload } from './use-citation-download'
import { useCitationTarget } from './use-citation-target'
import { useDocumentPreview } from './use-document-preview'
import { EMPTY_DOCUMENT_TARGET } from './document-target'

export const SourceDocumentDialog: FC<{
  open?: boolean
  citation: CitationRef
  onClose: () => void
}> = ({ open = true, citation, onClose }) => {
  const { target, previewIndex } = useCitationTarget(citation)
  const isDocument = target.kind === 'document'
  const isRis = target.kind === 'ris'
  const downloadTarget = target.kind === 'download' ? target : null
  const { download } = useCitationDownload(downloadTarget)
  const { openPreview, dialog, isOpen } = useDocumentPreview(
    isDocument ? target : EMPTY_DOCUMENT_TARGET,
    citation
  )

  const openedReportedRef = useRef(false)
  const reportOpened = (viewer: 'document' | 'view' | 'ris'): void => {
    if (openedReportedRef.current) return
    openedReportedRef.current = true
    capturePosthog('citation_opened', {
      source_kind: citation.document.kind,
      verified: Boolean(citation.locus?.key.endsWith('#quote')),
      viewer,
      ...citedAndOpenedPage(citation, target),
    })
  }

  useEffect(() => {
    if (isDocument && !isOpen)
      void openPreview(citation.locus).then((outcome) => {
        if (outcome === 'opened' || outcome === 'inView') reportOpened(outcome === 'inView' ? 'view' : 'document')
        if (outcome !== 'opened') onClose()
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDocument])

  const shownRef = useRef(false)
  useEffect(() => {
    if (isOpen) shownRef.current = true
    else if (shownRef.current) {
      shownRef.current = false
      onClose()
    }
  }, [isOpen, onClose])

  const downloadStartedRef = useRef(false)
  useEffect(() => {
    if (!downloadTarget || downloadStartedRef.current) return
    downloadStartedRef.current = true
    void download().finally(onClose)
  }, [downloadTarget, download, onClose])

  useEffect(() => {
    if (isRis || downloadTarget) return
    if (isDocument && previewIndex && !isOpen) return
    if (previewIndex && !isDocument) onClose()
  }, [previewIndex, isDocument, isRis, downloadTarget, isOpen, onClose])

  useEffect(() => {
    if (isRis) reportOpened('ris')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRis])

  if (isRis && target.kind === 'ris') {
    return (
      <CitationLawTextDialog
        target={target}
        citation={citation}
        signal={citation.document.tint}
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
      />
    )
  }

  if (downloadTarget) return null
  if (!isDocument) return null
  return <>{dialog}</>
}
