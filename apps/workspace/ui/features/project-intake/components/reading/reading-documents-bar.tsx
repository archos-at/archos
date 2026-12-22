'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { FolderUp, RefreshCw, Upload } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FileFigure, MAX_GLYPHS } from '@/components/ui/file-figure'
import { useElapsedSeconds } from '@/features/documents/hooks/use-transfer-rate'
import { useCoarsePointer } from '@/features/documents/hooks/use-coarse-pointer'
import { ProjectUppyUpload } from '@/features/documents/components/project-uppy-upload'
import { useLocale, useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
import { formatDurationShort } from '@/lib/format'
import { usePressed } from '../../hooks/use-pressed'
import type { ReadingDocuments } from './reading-milestones'

export interface DocumentTools {
  reread?: { busy: boolean; onReread: () => void | Promise<void> }
}

export interface AddDocumentsProps {
  projectId: string
  uploading: boolean
  onFiles: (files: File[]) => void
}

export function AddDocuments({
  projectId,
  uploading,
  onFiles,
  className,
}: AddDocumentsProps & {
  className?: string
}): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  const pickFiles = useRef<(() => void) | null>(null)
  const pickFolder = useRef<(() => void) | null>(null)
  const touch = useCoarsePointer()
  return (
    <>
      <span className="hidden">
        <ProjectUppyUpload
          projectId={projectId}
          onUpload={onFiles}
          isUploading={uploading}
          allowFolders
          pickFilesRef={pickFiles}
          pickFolderRef={pickFolder}
        />
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {className ? (
            <button data-attr="reading-add-documents" type="button" className={className} aria-busy={uploading || undefined} data-testid="reading-add-documents">
              {uploading ? t('documents.uploading') : t('documents.add')}
            </button>
          ) : (
            <Button
              type="button"
              variant="inline"
              className="text-muted-foreground hover:text-foreground font-normal pointer-coarse:min-h-11"
              aria-busy={uploading || undefined}
              data-testid="reading-add-documents"
            >
              {uploading ? t('documents.uploading') : t('documents.add')}
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={() => pickFiles.current?.()}>
            <Upload aria-hidden />
            {t('documents.addFiles')}
          </DropdownMenuItem>
          {/* iOS has no folder picker; a finger is not offered what cannot work. */}
          {!touch && (
            <DropdownMenuItem onSelect={() => pickFolder.current?.()}>
              <FolderUp aria-hidden />
              {t('documents.addFolder')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

export function ReadingDocumentsBar({
  documents,
  showUnread,
  since,
  tools,
}: {
  documents: ReadingDocuments
  showUnread: boolean
  since: number | null
  tools: DocumentTools
}): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  const { locale } = useLocale()
  const elapsed = useElapsedSeconds(since, since !== null)
  const [rereading, reread] = usePressed()
  const { read, total, unread } = documents
  const number = (value: number): string => value.toLocaleString(locale)
  const current = since !== null && total !== null && total <= MAX_GLYPHS && read < total ? 1 : 0
  return (
    <div data-testid="reading-documents">
      <FileFigure
        heading={t('documents.heading')}
        value={number(read)}
        of={total === null ? t('documents.word', { count: read }) : t('documents.ofTotal', { total: number(total) })}
        label={total === null ? t('documents.read', { count: read }) : t('documents.aria', { read, total })}
        parts={[
          { key: 'read', count: read, label: t('documents.parts.read'), state: 'full' },
          { key: 'current', count: current, label: '', state: 'part' },
          { key: 'rest', count: total === null ? 0 : Math.max(0, total - read - current), label: t('documents.parts.rest'), state: 'empty' },
        ]}
      />
      {since !== null && (
        <p className="text-muted-foreground mt-4 text-pretty text-sm">
          {t('documents.since', { time: formatDurationShort(elapsed, locale).replace(/\.$/, '') })}
        </p>
      )}
      {showUnread && unread > 0 && (
        <p className="text-muted-foreground mt-4 text-sm" data-testid="reading-unread">
          {t('documents.unread', { count: unread })}
          {tools.reread && (
            <>
              {' · '}
              <BusyButton
                type="button"
                variant="inline"
                className="gap-1 pointer-coarse:min-h-11"
                icon={<RefreshCw aria-hidden className="size-3.5" />}
                busy={rereading}
                blocked={tools.reread.busy}
                busyLabel={t('documents.rereadBusy')}
                aria-label={t('documents.rereadAria', { count: unread })}
                onClick={() => reread(async () => tools.reread?.onReread())}
              >
                {t('documents.reread')}
              </BusyButton>
            </>
          )}
        </p>
      )}
    </div>
  )
}
