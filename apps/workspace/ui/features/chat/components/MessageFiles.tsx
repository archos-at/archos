'use client'

import type { FC } from 'react'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { fileTypeIcon, isCitable } from '@/features/documents/chat-card-parts'
import { useDocumentsStore } from '@/features/documents/store'
import { trackedFileToFileItem } from '@/features/documents/types'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { useOpenStoredFile } from '../hooks/use-open-stored-file'
import type { MessageFile } from '../message-files'

const FILE_CLASS =
  'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-control border bg-background px-2 py-1 text-xs text-foreground pointer-coarse:min-h-11'

const Named: FC<{ fileName: string }> = ({ fileName }) => {
  const Icon = fileTypeIcon(null, fileName)
  return (
    <>
      <Icon aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
      <MiddleTruncate text={fileName} />
    </>
  )
}

const MessageFileChip: FC<{ fileName: string; conversationId?: string | null }> = ({ fileName, conversationId }) => {
  const t = useTranslations(chatCopy)
  const open = useOpenStoredFile()
  const tracked = useDocumentsStore((state) =>
    state.trackedFiles.find((file) => file.fileName === fileName && file.collectionName === conversationId),
  )
  if (!tracked?.serverFileId) {
    return (
      <span className={FILE_CLASS}>
        <Named fileName={fileName} />
      </span>
    )
  }
  const file = { ...trackedFileToFileItem(tracked), id: tracked.serverFileId }
  return (
    <button
      type="button"
      data-attr="chat-message-file"
      onClick={() => open({ file, corpus: 'session' })}
      aria-label={t(isCitable(file) ? 'fileReference.openAskAria' : 'fileReference.openAria', { name: fileName })}
      className={cn(
        FILE_CLASS,
        'hover:bg-hover focus-visible:ring-ring/50 transition-colors duration-quick ease-out focus-visible:ring-2 focus-visible:outline-none',
      )}
    >
      <Named fileName={fileName} />
    </button>
  )
}

export const MessageFiles: FC<{ files: readonly MessageFile[]; conversationId?: string | null }> = ({
  files,
  conversationId,
}) => {
  const t = useTranslations(chatCopy)
  return (
    <ul aria-label={t('messageFiles')} className="mb-2 flex flex-wrap gap-1.5" data-testid="message-files">
      {files.map((file) => (
        <li key={file.fileName} className="flex max-w-full min-w-0">
          <MessageFileChip fileName={file.fileName} conversationId={conversationId} />
        </li>
      ))}
    </ul>
  )
}
