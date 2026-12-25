'use client'

import { type FC, useState } from 'react'
import { ChevronDown, FileText } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { useLocale, useTranslations } from '@/i18n'
import { researchCopy } from '@/i18n/namespaces/research'
import { formatTime } from '@/shared/utils/format-time'

export interface FileInfo {
  id: string
  filename: string
  content: string
  timestamp?: Date | string
}

interface FileCardProps {
  file: FileInfo
}

const getFileExtension = (filename: string): string => {
  const parts = filename.split('.')
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : ''
}

const isMarkdownFile = (filename: string): boolean => {
  const ext = getFileExtension(filename)
  return ['md', 'markdown'].includes(ext)
}

export const FileCard: FC<FileCardProps> = ({ file }) => {
  const [isExpanded, setIsExpanded] = useState(false)
  const t = useTranslations(researchCopy)
  const { locale } = useLocale()

  const contentPreview = file.content
    ? file.content.substring(0, 100).replace(/\n/g, ' ') + (file.content.length > 100 ? '...' : '')
    : ''

  const shouldRenderMarkdown = isMarkdownFile(file.filename)

  return (
    <Collapsible
      open={isExpanded}
      onOpenChange={setIsExpanded}
      className="flex flex-col overflow-hidden rounded-surface border bg-muted"
    >
      {/* Header - always visible */}
      <CollapsibleTrigger data-attr="chat-toggle-expanded"
        className="w-full text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60"
      >
        <div className="flex w-full items-center gap-2 px-3 py-2">
          {/* File Icon */}
          <span className="shrink-0 text-muted-foreground" aria-hidden="true">
            <FileText className="size-4" />
          </span>

          {/* File Info */}
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{file.filename}</span>
          </div>

          {/* Line count */}
          {file.content && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {t('fileCard.lines', { count: file.content.split('\n').length })}
            </span>
          )}

          {/* Timestamp */}
          {file.timestamp && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatTime(file.timestamp, locale)}
            </span>
          )}

          {/* Expand/collapse icon */}
          <span
            className={cn(
              'text-muted-foreground transition-transform duration-quick motion-reduce:transition-none',
              isExpanded && 'rotate-180'
            )}
            aria-hidden="true"
          >
            <ChevronDown className="size-4" />
          </span>
        </div>
      </CollapsibleTrigger>

      {/* Collapsed preview */}
      {contentPreview && (
        <Collapsible open={!isExpanded}>
          <CollapsibleContent className="flex border-t px-3 pb-2">
            <span className="mt-1 truncate font-mono text-sm text-muted-foreground">
              {contentPreview}
            </span>
          </CollapsibleContent>
        </Collapsible>
      )}

      {/* Expanded content */}
      <CollapsibleContent className="flex flex-col gap-3 border-t px-3 pb-3">
        {file.content && (
          <div className="mt-2 flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('fileCard.content')}
            </span>
            {shouldRenderMarkdown ? (
              <div className="max-h-96 overflow-auto rounded bg-muted p-2">
                <MarkdownRenderer content={file.content} compact />
              </div>
            ) : (
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 font-mono text-xs">
                {file.content}
              </pre>
            )}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
