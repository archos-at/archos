'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import type { BaseKnowledgeEntry } from '@/adapters/api/base-knowledge-client'
import { fileItemFromStatus, type FileItem } from '@/features/documents/file-preview'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { StandardFacts } from './standard-facts'

interface StandardFileProps {
  entry: BaseKnowledgeEntry
  canManage: boolean
  onClose: () => void
  onManage: () => void
  onOpenEdition: (entryId: string) => void
  onChanged: (entry: BaseKnowledgeEntry | null) => void
  onUnavailable: () => void
}

type StatusBody = Parameters<typeof fileItemFromStatus>[0]

export function StandardFile({ entry, canManage, onClose, onManage, onOpenEdition, onChanged, onUnavailable }: StandardFileProps): JSX.Element | null {
  const [file, setFile] = useState<FileItem | null>(null)
  const documentId = entry.documentId
  const latest = useRef({ entry, canManage, onClose, onManage, onOpenEdition, onChanged, onUnavailable })
  latest.current = { entry, canManage, onClose, onManage, onOpenEdition, onChanged, onUnavailable }

  useEffect(() => {
    let cancelled = false
    setFile(null)
    fetch(`/api/documents/${encodeURIComponent(documentId)}/status`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`status ${response.status}`)
        const body = (await response.json()) as Partial<StatusBody>
        if (cancelled) return
        setFile({
          ...fileItemFromStatus({ ...body, id: documentId, filename: body.filename ?? latest.current.entry.fileName } as StatusBody),
          baseKnowledgeEntryId: latest.current.entry.id,
        })
      })
      .catch(() => !cancelled && latest.current.onUnavailable())
    return () => {
      cancelled = true
    }
  }, [documentId])

  useEffect(() => {
    if (!file) return
    const facts = (
      <StandardFacts
        entry={entry}
        canManage={canManage}
        onManage={() => latest.current.onManage()}
        onOpenEdition={(entryId) => latest.current.onOpenEdition(entryId)}
        onChanged={(changed) => latest.current.onChanged(changed)}
      />
    )
    useFilePreviewStore.getState().reveal(file, {
      scope: 'officeShelf',
      shelf: 'office_shelf',
      canManage,
      detailsLead: facts,
      onDeleted: () => latest.current.onChanged(null),
    })
  }, [file, entry, canManage])

  useEffect(() => {
    if (!file) return
    const unsubscribe = useFilePreviewStore.subscribe((state, previous) => {
      if (previous.file?.id === file.id && state.file?.id !== file.id) latest.current.onClose()
    })
    return () => {
      unsubscribe()
      const preview = useFilePreviewStore.getState()
      if (preview.file?.id === file.id && preview.mode === 'modal' && !preview.handoff) preview.close()
    }
  }, [file])

  if (file) return null
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} mobilePresentation="none" className="w-auto p-6" aria-describedby={undefined} data-testid="standard-file-loading">
        <DialogTitle className="sr-only">{entry.fileName}</DialogTitle>
        <Spinner size="lg" />
      </DialogContent>
    </Dialog>
  )
}
