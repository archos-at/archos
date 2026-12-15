'use client'

import type { FC } from 'react'
import { RotateCcw } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { FileTextPage } from '@/features/documents/components/file-text-page'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { formatBytes } from '@/lib/format'

interface DocumentDraftPreviewDialogProps {
  open: boolean
  onClose: () => void
  title: string
  path: string
  version: number
  bytes: number
  content: string | null
  loading: boolean
  failed: boolean
  onRetry: () => void
  contentType?: string
}

export const DocumentDraftPreviewDialog: FC<DocumentDraftPreviewDialogProps> = ({
  open,
  onClose,
  title,
  path,
  version,
  bytes,
  content,
  loading,
  failed,
  onRetry,
  contentType = 'text/markdown',
}) => {
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        data-testid="document-draft-preview"
        className="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-3xl"
      >
        {/* Fixed chrome: the title and the facts never scroll away, and never
            shrink under the words below. `leading-snug`, because the dialog
            title's `leading-none` clipped the first line's ascenders. Both lines
            wrap rather than truncate: a `title` attribute is never shown on a
            phone, so a clipped name would be unreadable there. */}
        <div className="min-w-0 shrink-0">
          <DialogTitle className="pr-8 leading-snug break-words">{title}</DialogTitle>
          <p
            className="card-caption text-muted-foreground font-mono break-words"
            data-testid="document-draft-preview-meta"
          >
            {path}
            {/* One write is no history: the counter appears only once the path
                has been written again. The size stays — this is the surface
                that shows the words it measures. */}
            {version > 1 && ` · ${t('cards.documentDraft.version', { version })}`} ·{' '}
            {formatBytes(bytes, locale)}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <p
              className="text-muted-foreground py-8 text-center text-sm"
              data-testid="document-draft-preview-loading"
            >
              {t('cards.documentDraft.previewLoading')}
            </p>
          ) : failed || content === null ? (
            <div
              className="rounded-control bg-muted/30 flex flex-col items-center gap-3 border border-dashed px-4 py-8 text-center"
              data-testid="document-draft-preview-error"
            >
              <p className="text-muted-foreground text-sm">
                {t('cards.documentDraft.previewError')}
              </p>
              <button
                type="button"
                onClick={onRetry}
                data-testid="document-draft-preview-retry"
                className="rounded-control bg-background hover:bg-desk focus-visible:ring-ring/50 inline-flex min-h-11 items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                {t('cards.documentDraft.previewRetry')}
              </button>
            </div>
          ) : (
            <div data-testid="document-draft-preview-content">
              {/* Unconstrained: the page's own 720px cap already matches this
                  dialog's content width, so capping it again would only
                  re-narrow what the dialog just widened. */}
              <FileTextPage
                text={content}
                truncated={false}
                contentType={contentType}
                truncatedLabel=""
                className="max-w-none"
              />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
