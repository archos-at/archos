'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { FolderUp, Info, RefreshCw, Upload } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { ProjectUppyUpload } from '@/features/documents/components/project-uppy-upload'
import { useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
import { usePressed } from '../../hooks/use-pressed'
import { ProgressCount } from '../progress-count'
import type { ReadingDocuments } from './reading-milestones'

export interface DocumentTools {
  reread?: { busy: boolean; onReread: () => void | Promise<void> }
}

export interface AddDocumentsProps {
  uploading: boolean
  onFiles: (files: File[]) => void
}

export function AddDocuments({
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
          onUpload={onFiles}
          isUploading={uploading}
          allowFolders
          projectFolder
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
  filedUnread,
  showUnread,
  tools,
}: {
  documents: ReadingDocuments
  filedUnread: number
  showUnread: boolean
  tools: DocumentTools
}): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  const [rereading, reread] = usePressed()
  const { read, total, unread } = documents
  const readable = total ?? read + unread
  return (
    <div data-testid="reading-documents">
      <ProgressCount
        eyebrow={t('documents.eyebrow')}
        done={read}
        total={total}
        of={total === null ? undefined : t('documents.total', { total })}
        label={total === null ? t('documents.read', { count: read }) : t('documents.aria', { read, total })}
        countLands
      />
      {showUnread && unread > 0 && (
        <p className="text-muted-foreground mt-3 text-[13px]" data-testid="reading-unread">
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
      {filedUnread > 0 && (
        <p className="text-muted-foreground mt-3 flex gap-2.5 text-pretty text-[13px] leading-snug" data-testid="reading-filed-unread">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('documents.filedUnread', { filed: readable + filedUnread, readable, count: filedUnread })}
        </p>
      )}
    </div>
  )
}
