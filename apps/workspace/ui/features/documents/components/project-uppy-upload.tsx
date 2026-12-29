'use client'

import { useEffect, useRef, type MutableRefObject } from 'react'
import { cn } from '@/lib/utils'
import { Plus, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { GlyphSwap } from '@/components/motion/swap'
import { useInSectionToolRow, useSectionToolTier } from '@/components/shell/project-section-frame'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import type { NewPage } from '@/hooks/use-new-page-offer'
import { useLocale, useTranslations } from '@/i18n'
import { captureCopy } from '@/i18n/namespaces/capture'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { formatBytes } from '@/lib/format'
import { useAppConfig } from '@/shared/context'
import { withZipAccepted } from '../lib/zip-types'
import { withMailArchivesAccepted } from '../lib/mail-archive'
import { withProjectFormatsAccepted } from '../validation'
import { documentsOnlyAccept, photoIntake, prepareSitePhotos } from '../lib/site-photo'
import { AddMenu } from './add-menu'

interface ProjectUppyUploadProps {
  onUpload: (files: File[], target?: { folderId: string | null }) => void
  isUploading: boolean
  variant?: 'default' | 'secondary'
  size?: 'sm' | 'default'
  label?: string
  glyphOnly?: boolean
  allowFolders?: boolean
  /** False for who may add pages here but no files. */
  takesFiles?: boolean
  newPage?: NewPage
  onNewFolder?: () => void
  pickFilesRef?: MutableRefObject<((folderId?: string | null) => void) | null>
  pickFolderRef?: MutableRefObject<(() => void) | null>
  onSendByMail?: () => void
  onImportMailArchive?: () => void
  onImportPages?: () => void
  acceptsMailArchives?: boolean
  /** The files land in a project, which keeps more formats than it reads. */
  projectFolder?: boolean
}

export function ProjectUppyUpload({
  onUpload,
  isUploading,
  variant = 'default',
  size = 'sm',
  label,
  glyphOnly = false,
  allowFolders = false,
  takesFiles = true,
  newPage,
  onNewFolder,
  pickFilesRef,
  pickFolderRef,
  onSendByMail,
  onImportMailArchive,
  onImportPages,
  acceptsMailArchives = false,
  projectFolder = false,
}: ProjectUppyUploadProps) {
  const t = useTranslations(filesCopy)
  const tCapture = useTranslations(captureCopy)
  const tPages = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const inputRef = useRef<HTMLInputElement>(null)
  const pickedInto = useRef<string | null | undefined>(undefined)
  const pickFiles = (folderId: string | null | undefined): void => {
    pickedInto.current = folderId
    inputRef.current?.click()
  }
  const folderInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const libraryInputRef = useRef<HTMLInputElement>(null)
  const touch = useCoarsePointer()
  useEffect(() => {
    if (pickFilesRef)
      pickFilesRef.current = (folderId) => {
        pickedInto.current = folderId
        inputRef.current?.click()
      }
    if (pickFolderRef) pickFolderRef.current = () => folderInputRef.current?.click()
    return () => {
      if (pickFilesRef) pickFilesRef.current = null
      if (pickFolderRef) pickFolderRef.current = null
    }
  }, [pickFilesRef, pickFolderRef])
  const createsToo = newPage !== undefined || onNewFolder !== undefined
  const buttonLabel = label ?? t(createsToo ? 'add.label' : 'upload.upload')
  const creating = newPage?.creating === true
  const waits = isUploading && !createsToo
  const Glyph = createsToo ? Plus : Upload
  const tier = useSectionToolTier()
  const headerInstance = useInSectionToolRow() && !glyphOnly
  const compact = headerInstance && tier === 'narrow' && !createsToo
  const { fileUpload } = useAppConfig()
  const acceptedTypes = withZipAccepted(fileUpload.acceptedTypes)
  const photos = photoIntake(fileUpload)
  const photoEntries = allowFolders && touch
  const documentsAccept = photoEntries ? documentsOnlyAccept(acceptedTypes) : acceptedTypes
  const shelfAccept = projectFolder && fileUpload.projectFormats ? withProjectFormatsAccepted(documentsAccept) : documentsAccept
  const filesAccept = acceptsMailArchives ? withMailArchivesAccepted(shelfAccept) : shelfAccept

  const handleChange =
    (source: 'camera' | 'picker' = 'picker') =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = Array.from(e.target.files ?? [])
      e.target.value = ''
      const into = e.target === inputRef.current ? pickedInto.current : undefined
      pickedInto.current = undefined
      if (selected.length === 0) return
      void prepareSitePhotos(selected, {
        source,
        prefix: tCapture('photos.fileNamePrefix'),
        imagesAccepted: photos.available,
      }).then(({ files, unconvertibleHeic }) => {
        const rest = selected.filter((file) => unconvertibleHeic.includes(file.name))
        if (files.length + rest.length > 0) onUpload([...files, ...rest], into === undefined ? undefined : { folderId: into })
      })
    }

  const input = (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={filesAccept}
        className="hidden"
        onChange={handleChange()}
        data-testid="project-upload-input"
      />
      {allowFolders && (
        <input
          ref={folderInputRef}
          type="file"
          multiple
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          className="hidden"
          onChange={handleChange()}
          data-testid="project-upload-folder-input"
        />
      )}
      {photoEntries && photos.available && (
        <>
          <input
            ref={libraryInputRef}
            type="file"
            multiple
            accept={photos.accept}
            className="hidden"
            onChange={handleChange()}
            data-testid="project-upload-library-input"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept={photos.accept}
            capture="environment"
            className="hidden"
            onChange={handleChange('camera')}
            data-testid="project-upload-camera-input"
          />
        </>
      )}
    </>
  )

  const typesLabel = acceptedTypes
    .split(',')
    .map((ext) => ext.trim().replace(/^\./, '').toUpperCase())
    .filter(Boolean)
    .join(', ')

  const trigger = (
    <Button
      type="button"
      onClick={allowFolders ? undefined : () => pickFiles(undefined)}
      disabled={waits || creating}
      aria-busy={creating || undefined}
      size={size}
      variant={headerInstance ? 'secondary' : variant}
      className={cn('gap-2', compact && 'gap-1 px-2.5')}
      title={compact ? buttonLabel : undefined}
    >
      <GlyphSwap name={waits || creating ? 'busy' : 'idle'}>
        {waits || creating ? <Spinner size="sm" /> : <Glyph className="size-4" aria-hidden />}
      </GlyphSwap>
      <span className={cn((glyphOnly || compact) && 'sr-only')}>
        {waits ? t('upload.uploading') : creating ? tPages('creating') : buttonLabel}
      </span>
    </Button>
  )

  if (!allowFolders) {
    return (
      <>
        {input}
        {trigger}
      </>
    )
  }

  return (
    <>
      {takesFiles && input}
      <AddMenu
        trigger={trigger}
        newPage={newPage}
        onNewFolder={onNewFolder}
        files={
          takesFiles
            ? {
                isUploading,
                pickFiles: () => pickFiles(undefined),
                pickFolder: touch ? undefined : () => folderInputRef.current?.click(),
                photos: photoEntries
                  ? {
                      unavailable: photos.available
                        ? null
                        : tCapture(photos.reason === 'vlm-unavailable' ? 'photos.unavailableVision' : 'photos.unavailableNotEnabled'),
                      takePhoto: () => cameraInputRef.current?.click(),
                      pickPhotos: () => libraryInputRef.current?.click(),
                    }
                  : undefined,
                importPages: onImportPages,
                sendByMail: onSendByMail,
                importMailArchive: onImportMailArchive,
                limits: (
                  <>
                    {!touch && <span className="block">{t('uploadZone.dropAnywhere')}</span>}
                    {typesLabel} · {t('uploadZone.maxSizeShort', { size: formatBytes(fileUpload.maxFileSize, locale) })}
                    {acceptsMailArchives && <span className="mt-1 block">{t('uploadZone.mailArchives')}</span>}
                  </>
                ),
              }
            : undefined
        }
      />
    </>
  )
}
