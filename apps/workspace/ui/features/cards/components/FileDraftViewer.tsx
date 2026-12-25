'use client'

import { useCallback, type FC } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileExtChip } from '@/features/documents/chat-card-parts'
import { LazyHtmlViewDialog as HtmlViewDialog } from '@/features/html-views/lazy'
import { PdfViewerDialog } from '@/features/knowledge/file-preview'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { DraftFileType } from '@/lib/conversations/draft-media'
import { fetchConversationDraft, type DraftFileUrls } from '../lib/document-draft-preview'
import { DocumentDraftPreviewDialog } from './DocumentDraftPreviewDialog'

interface FileDraftViewerProps {
  open: boolean
  onClose: () => void
  type: DraftFileType
  name: string
  title: string
  path: string
  version: number
  bytes: number
  conversationId: string
  urls: DraftFileUrls
}

const HtmlViewer: FC<FileDraftViewerProps> = ({ open, onClose, name, title, path, conversationId, urls }) => {
  const loadSource = useCallback(
    () => fetchConversationDraft(conversationId, path).then((draft) => draft.content ?? ''),
    [conversationId, path],
  )
  return (
    <HtmlViewDialog
      open={open}
      onClose={onClose}
      title={title}
      source={{ src: urls.view }}
      loadSource={loadSource}
      download={{ href: urls.download, name }}
    />
  )
}

export const FileDraftViewer: FC<FileDraftViewerProps> = (props) => {
  const { open, onClose, type, name, title, path, version, bytes, conversationId, urls } = props
  const t = useTranslations(chatCopy)

  if (type.preview === 'html') return <HtmlViewer {...props} />
  if (type.preview === 'table' || type.preview === 'text') {
    return (
      <DocumentDraftPreviewDialog
        open={open}
        onClose={onClose}
        title={title}
        path={path}
        version={version}
        bytes={bytes}
        conversationId={conversationId}
        contentType={type.preview === 'table' ? 'text/csv' : 'text/plain'}
      />
    )
  }

  const isImage = type.preview === 'image'
  const description =
    type.preview === 'office'
      ? t('cards.fileDraft.viewerOffice', { format: t(`cards.fileDraft.format.${type.format}` as 'cards.fileDraft.format.word') })
      : t('cards.fileDraft.viewerDraft')

  return (
    <PdfViewerDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      fileName={name}
      title={title}
      src={isImage ? urls.download : urls.rendition}
      isImage={isImage}
      description={description}
      headerChip={<FileExtChip filename={name} size="sm" />}
      headerActions={
        <Button asChild variant="secondary" size="sm">
          <a href={urls.download} download={name} aria-label={t('cards.fileDraft.downloadName', { name })}>
            <Download aria-hidden />
            {t('cards.fileDraft.download')}
          </a>
        </Button>
      }
    />
  )
}
