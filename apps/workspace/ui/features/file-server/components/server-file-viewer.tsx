'use client'

import type { JSX, KeyboardEvent } from 'react'
import { Download } from 'lucide-react'
import { serverFileShownHref } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { DOCUMENT_HEADER_ICON } from '@/components/ui/document-frame'
import { FileExtChip, FileSteps, pagesTakeKey, stepOfKey, usePhoneLayout, type PreviewSteps } from '@/features/documents'
import { PdfViewerDialog } from '@/features/knowledge/file-preview'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { lastStep } from '../lib/address'
import type { Standing } from '../lib/keeping'
import { isPicture } from '../lib/shown'
import { StandingAction } from './standing-action'

export interface ServerFileViewerProps {
  projectId: string
  path: string
  open: boolean
  /** Null while it is not known yet what the project has of this file. */
  standing: Standing | null
  steps: PreviewSteps | null
  /** Where in the file a link pointed. */
  mark?: { page: number | null; highlight: string | null }
  onDownload: () => void
  onClose: () => void
  onFailed: () => void
}

const rowOf = (path: string): HTMLElement | null => (typeof document === 'undefined' ? null : document.querySelector(`[data-path="${CSS.escape(path)}"] a`))

/** A file of the office's server, read where it lies: the project has it only once somebody files it. */
export function ServerFileViewer({ projectId, path, open, standing, steps, mark, onDownload, onClose, onFailed }: ServerFileViewerProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const name = lastStep(path)
  const phone = usePhoneLayout()
  const step = (event: KeyboardEvent<HTMLElement>): void => {
    const direction = stepOfKey(event)
    const go = direction && steps?.[direction]
    if (!go || pagesTakeKey(event)) return
    event.preventDefault()
    go()
  }
  return (
    <PdfViewerDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      fileName={name}
      src={serverFileShownHref(projectId, path)}
      isImage={isPicture(path)}
      page={mark?.page}
      highlight={mark?.highlight}
      onImageError={onFailed}
      onKeyDown={step}
      returnFocusTo={rowOf(path)}
      headerChip={<FileExtChip filename={name} size="xs" />}
      menu={phone ? [{ type: 'item', id: 'download', label: t('place.download'), icon: Download, onSelect: onDownload, attr: 'server-viewer-download' }] : []}
      headerActions={
        <>
          {steps && <FileSteps steps={steps} onStep={(direction) => steps[direction]?.()} />}
          {standing && <StandingAction projectId={projectId} name={name} standing={standing} />}
          {!phone && <Button type="button" variant="secondary" size="icon" className={DOCUMENT_HEADER_ICON} onClick={onDownload} aria-label={t('place.downloadNamed', { name })} title={t('place.download')} data-attr="server-viewer-download" data-testid="server-viewer-download">
            <Download aria-hidden />
          </Button>}
        </>
      }
    />
  )
}
