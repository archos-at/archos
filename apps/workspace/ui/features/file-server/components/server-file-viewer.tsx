'use client'

import type { JSX, KeyboardEvent } from 'react'
import Link from 'next/link'
import { Check, Download, FolderInput } from 'lucide-react'
import { serverFileHref } from '@/adapters/api/file-server-client'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { DOCUMENT_HEADER_ICON, DOCUMENT_HEADER_WORD } from '@/components/ui/document-frame'
import { documentFilesHref, FileExtChip, FileSteps, pagesTakeKey, stepOfKey, type PreviewSteps } from '@/features/documents'
import { PdfViewerDialog } from '@/features/knowledge/file-preview'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { cn } from '@/lib/utils'
import { lastStep } from '../lib/address'
import type { Standing } from '../lib/keeping'
import { isPicture } from '../lib/shown'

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

const rowOf = (path: string): HTMLElement | null => document.querySelector(`[data-path="${CSS.escape(path)}"] a`)

/** A file of the office's server, read where it lies: the project has it only once somebody files it. */
export function ServerFileViewer({ projectId, path, open, standing, steps, mark, onDownload, onClose, onFailed }: ServerFileViewerProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const name = lastStep(path)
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
      src={serverFileHref(projectId, path)}
      isImage={isPicture(path)}
      page={mark?.page}
      highlight={mark?.highlight}
      onImageError={onFailed}
      onKeyDown={step}
      returnFocusTo={rowOf(path)}
      headerChip={<FileExtChip filename={name} size="xs" />}
      headerActions={
        <>
          {steps && <FileSteps steps={steps} onStep={(direction) => steps[direction]?.()} />}
          {standing && <StandingAction projectId={projectId} name={name} standing={standing} />}
          <Button type="button" variant="secondary" size="icon" className={DOCUMENT_HEADER_ICON} onClick={onDownload} aria-label={t('place.downloadNamed', { name })} title={t('place.download')} data-attr="server-viewer-download" data-testid="server-viewer-download">
            <Download aria-hidden />
          </Button>
        </>
      }
    />
  )
}

function StandingAction({ projectId, name, standing: { inProject, running, keep } }: { projectId: string; name: string; standing: Standing }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  if (keep) {
    return (
      <BusyButton
        type="button"
        variant={inProject ? 'default' : 'secondary'}
        size="sm"
        className={cn(DOCUMENT_HEADER_WORD, '@max-md:[&>span]:sr-only')}
        icon={<FolderInput aria-hidden />}
        busy={running}
        busyLabel={t('place.keeping')}
        onClick={keep}
        aria-label={t(inProject ? 'place.keepNewer' : 'place.keepNamed', { name })}
        title={t(inProject ? 'place.keepNewer' : 'place.keepNamed', { name })}
        data-attr="server-viewer-keep"
        data-testid="server-viewer-keep"
      >
        {t(inProject ? 'place.newer' : 'place.keep')}
      </BusyButton>
    )
  }
  if (!inProject) return null
  return (
    <Button asChild variant="secondary" size="sm" className={DOCUMENT_HEADER_WORD} data-attr="server-viewer-in-project">
      <Link href={documentFilesHref(projectId, inProject.document_id)} aria-label={t('place.openInProject', { name })} data-testid="server-viewer-in-project">
        {!inProject.newer && !inProject.differs && <Check className="text-success" aria-hidden />}
        <span className="@max-md:sr-only">{t(inProject.newer ? 'place.older' : 'place.inProject')}</span>
      </Link>
    </Button>
  )
}
