'use client'

import { useEffect, useState, type FC } from 'react'
import { RotateCcw } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { FileTextPage } from '@/features/documents/components/file-text-page'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { formatBytes } from '@/lib/format'
import { fetchConversationDraft } from '../lib/document-draft-preview'

interface DocumentDraftPreviewDialogProps {
  open: boolean
  onClose: () => void
  title: string
  path: string
  version: number
  bytes: number
  conversationId: string
  contentType?: string
}

export const DocumentDraftPreviewDialog: FC<DocumentDraftPreviewDialogProps> = ({
  open,
  onClose,
  title,
  path,
  version,
  bytes,
  conversationId,
  contentType = 'text/markdown',
}) => {
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()
  const [content, setContent] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const settle = (text: string | null) => {
      if (cancelled) return
      setContent(text)
      setLoading(false)
    }
    setLoading(true)
    fetchConversationDraft(conversationId, path).then(
      (draft) => settle(draft.content ?? null),
      () => settle(null),
    )
    return () => {
      cancelled = true
    }
  }, [open, conversationId, path, version, attempt])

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
          <DialogTitle className="pr-8 leading-snug break-words">
            {title}
          </DialogTitle>
          <p
            className="card-caption font-mono break-words text-muted-foreground"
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
            <p className="py-8 text-center text-sm text-muted-foreground" data-testid="document-draft-preview-loading">
              {t('cards.documentDraft.previewLoading')}
            </p>
          ) : content === null ? (
            <div
              className="flex flex-col items-center gap-3 rounded-control border border-dashed bg-muted/30 px-4 py-8 text-center"
              data-testid="document-draft-preview-error"
            >
              <p className="text-sm text-muted-foreground">{t('cards.documentDraft.previewError')}</p>
              <button
                type="button"
                onClick={() => setAttempt((count) => count + 1)}
                data-testid="document-draft-preview-retry"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-control border bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:bg-desk focus-visible:ring-2 focus-visible:ring-ring/50"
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
