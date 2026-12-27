'use client'

import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { Archive, Boxes, FileText } from 'lucide-react'
import { sourceBase } from '@/lib/ui/source-tint'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { listedFileName } from '../components/mail-thread/mail-thread-file'
import { inferDocumentKind, isPageFile } from '../document-kind'
import type { FileItem } from '../file-types'
import type { FileShelf } from '../lib/file-shelf'
import { useIngestionCompleteToast } from './use-ingestion-complete-toast'

export const COMPLETION_BATCH_MS = 8000

export function useCompletionToast(files: FileItem[], shelf: FileShelf): void {
  const t = useTranslations(filesCopy)
  const { source, messages } = shelf
  const batch = useRef<{ count: number; until: number; id: string }>({ count: 0, until: 0, id: '' })
  useIngestionCompleteToast(
    files,
    useCallback(
      (file: FileItem) => {
        if (isPageFile(file)) return
        const isModel =
          inferDocumentKind({ filename: file.filename, contentType: file.contentType, tags: file.tags }) ===
          'model'
        const Icon = isModel ? Boxes : source === 'office' ? Archive : FileText
        const now = Date.now()
        const running = batch.current
        batch.current =
          now < running.until
            ? { count: running.count + 1, until: now + COMPLETION_BATCH_MS, id: running.id }
            : { count: 1, until: now + COMPLETION_BATCH_MS, id: `files-ready-${now}` }
        const { count, id } = batch.current
        const message =
          count > 1
            ? t('toast.manyReady', { count })
            : isModel
              ? t('toast.modelReady', { name: listedFileName(file) })
              : messages.ingestionComplete(listedFileName(file))
        toast.success(message, {
          id,
          icon: <Icon className="size-4" style={{ color: sourceBase(source === 'personal' ? 'project' : source) }} aria-hidden />,
        })
      },
      [t, source, messages]
    )
  )
}
