'use client'

import { useState, type JSX } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DOCUMENT_DIALOG_FRAME } from '@/components/ui/document-frame'
import { surfaceOf } from '@/lib/documents/file-surface'
import { versionFileUrl } from '@/lib/documents/lifecycle-client'
import { versionContentUrl } from '@/lib/documents/revision-timeline'
import type { FileItem } from '../file-types'
import { EarlierModel } from './document-view/ifc-viewers'
import { RowAction } from './revision-timeline-row'

interface VersionOpenActionProps {
  file: Pick<FileItem, 'id' | 'filename' | 'contentType'>
  versionId: string
  /** A version that was once the current one has its file; a draft has only its content. */
  hasFile: boolean
  label: string
  name: string
  origin: string
}

/** Opens an earlier version as what it is: a building in 3D, any other file as the browser shows it. */
export function VersionOpenAction({ file, versionId, hasFile, label, name, origin }: VersionOpenActionProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const address = hasFile ? versionFileUrl(file.id, versionId) : versionContentUrl(file.id, versionId)
  if (!hasFile || surfaceOf(file).kind !== 'model') {
    return (
      <RowAction asChild>
        <a href={address} target="_blank" rel="noreferrer" data-testid="revision-version-open">
          {label}
        </a>
      </RowAction>
    )
  }
  return (
    <>
      <RowAction onClick={() => setOpen(true)} data-testid="revision-version-open" data-attr="model-version-open">
        {label}
      </RowAction>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={DOCUMENT_DIALOG_FRAME} mobilePresentation="none">
          <DialogHeader className="shrink-0 p-4 pr-12 text-left">
            <DialogTitle>{name}</DialogTitle>
            <DialogDescription>{origin}</DialogDescription>
          </DialogHeader>
          <EarlierModel address={address} className="min-h-0 flex-1 rounded-none" />
        </DialogContent>
      </Dialog>
    </>
  )
}
