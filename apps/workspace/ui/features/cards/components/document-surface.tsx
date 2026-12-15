'use client'

import type { FC } from 'react'
import { ArrowUpRight, CloudAlert, FileSearch, RotateCcw } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { openFilePeek } from '@/features/documents/lib/open-file-peek'
import type { FileItem } from '@/features/documents/components/project-file-workspace'
import type { ResolvedSurfacedDocument } from '@/features/documents/hooks/use-surfaced-documents'

export function peekFile(
  file: FileItem,
  source: 'project' | 'office' | null,
  projectId?: string | null
): void {
  openFilePeek({ file, source, projectId })
}

export const UnresolvedCard: FC<{ entry: ResolvedSurfacedDocument; projectId?: string | null }> = ({
  entry,
  projectId,
}) => {
  const t = useTranslations(chatCopy)
  const isOffice = entry.surfaced.source === 'office'
  const href = isOffice
    ? '/app/office-shelf'
    : projectId
      ? `/app/projects/${projectId}/files`
      : '/app/office-shelf'
  const actionLabel =
    isOffice || !projectId ? t('documentAnswer.openInOfficeShelf') : t('documentAnswer.openInFiles')

  return (
    <a
      href={href}
      data-testid="document-answer-unresolved"
      className="group rounded-surface bg-muted/40 hover:bg-desk focus-visible:ring-ring/50 flex h-full min-w-0 flex-col overflow-hidden border border-dashed text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <div className="bg-card/60 w-full flex-1 overflow-hidden rounded-b-lg shadow-2xs">
        <div className="bg-card/40 text-muted-foreground/45 flex h-[124px] w-full items-center justify-center border-b">
          <FileSearch className="size-7" aria-hidden />
        </div>
        <div className="px-3.5 pt-[11px] pb-3">
          <p className="text-foreground/80 text-xs font-medium [overflow-wrap:anywhere]">
            {entry.surfaced.file_name}
          </p>
          <p className="text-muted-foreground mt-1 text-[11px] leading-[1.45]">
            {t('documentAnswer.unresolvedHint')}
          </p>
          <span className="text-primary mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium group-hover:underline">
            {actionLabel}
            <ArrowUpRight className="size-3.5" aria-hidden />
          </span>
        </div>
      </div>
    </a>
  )
}

export const ResolveErrorState: FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const t = useTranslations(chatCopy)
  return (
    <div
      data-testid="document-answer-error"
      className="rounded-control bg-muted/30 flex flex-col items-center gap-3 border border-dashed px-4 py-8 text-center"
    >
      <CloudAlert className="text-muted-foreground/50 size-7" aria-hidden />
      <p className="text-muted-foreground text-xs">{t('documentAnswer.loadError')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-control bg-background hover:bg-desk focus-visible:ring-ring/50 inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <RotateCcw className="size-3.5" aria-hidden />
        {t('documentAnswer.retry')}
      </button>
    </div>
  )
}
