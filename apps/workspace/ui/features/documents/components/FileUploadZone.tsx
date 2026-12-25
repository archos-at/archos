'use client'

import { type ChangeEvent, type FC, useCallback, useRef } from 'react'
import { Upload } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { captureCopy } from '@/i18n/namespaces/capture'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatBytes } from '@/lib/format'
import { useIsCurrentSessionBusy } from '@/features/chat'
import { useFileDragDrop } from '../hooks/use-file-drag-drop'
import { photoIntake, prepareSitePhotos } from '../lib/site-photo'
import { ACCEPTED_FILE_TYPES, MAX_FILE_SIZE } from '../constants'
import { motion, springPress } from '@/components/motion'
import { cn } from '@/lib/utils'

interface FileUploadZoneProps {
  maxFileSize?: number
  acceptedTypes?: string
  onUpload?: (files: File[]) => void
  isUploading?: boolean
}

export const FileUploadZone: FC<FileUploadZoneProps> = ({
  maxFileSize = MAX_FILE_SIZE,
  acceptedTypes = ACCEPTED_FILE_TYPES,
  onUpload,
  isUploading = false,
}) => {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const isBusy = useIsCurrentSessionBusy()
  const inputRef = useRef<HTMLInputElement>(null)

  const uploadDisabled = isUploading || isBusy

  const tCapture = useTranslations(captureCopy)
  const handleValueChange = useCallback(
    (selected: File[]) => {
      if (selected.length === 0) return
      void prepareSitePhotos(selected, {
        source: 'picker',
        prefix: tCapture('photos.fileNamePrefix'),
        imagesAccepted: photoIntake({ acceptedTypes }).available,
      }).then(({ files, unconvertibleHeic }) => {
        const rest = selected.filter((file) => unconvertibleHeic.includes(file.name))
        if (files.length + rest.length > 0) onUpload?.([...files, ...rest])
      })
    },
    [onUpload, tCapture, acceptedTypes]
  )

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? [])
      handleValueChange(files)
      event.target.value = ''
    },
    [handleValueChange]
  )

  const { isDragging, isUnsupportedDrag, dragHandlers } = useFileDragDrop({
    onDrop: handleValueChange,
    disabled: uploadDisabled,
  })

  const openFilePicker = useCallback(() => {
    if (!uploadDisabled) inputRef.current?.click()
  }, [uploadDisabled])

  return (
    <motion.div
      {...dragHandlers}
      animate={{ scale: isDragging ? 1.01 : 1 }}
      transition={springPress}
      role="button"
      tabIndex={uploadDisabled ? -1 : 0}
      aria-disabled={uploadDisabled}
      onClick={openFilePicker}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && !uploadDisabled) {
          event.preventDefault()
          openFilePicker()
        }
      }}
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-control border-2 border-dashed px-6 py-10 text-center transition-colors duration-quick ease-out focus-visible:ring-2 focus-visible:ring-ring/50',
        isDragging && isUnsupportedDrag && 'border-destructive bg-destructive/5',
        isDragging && !isUnsupportedDrag && 'border-ring bg-primary/5',
        !isDragging && 'border-border bg-muted hover:border-ring hover:bg-selected',
        uploadDisabled && 'pointer-events-none cursor-not-allowed opacity-50'
      )}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={acceptedTypes}
        disabled={uploadDisabled}
        onChange={handleInputChange}
        data-testid="nv-upload-input-element"
        className="hidden"
      />
      <Upload className="size-6 text-muted-foreground" aria-hidden />
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-primary">{t('uploadZone.clickToUpload')}</span>{t('uploadZone.orDragAndDrop')}
      </p>
      <p className="text-xs text-muted-foreground">
        <span>{t('uploadZone.maxSize', { size: formatBytes(maxFileSize, locale) })}</span>
        <span> · </span>
        <span>{t('uploadZone.accepts', { types: acceptedTypes })}</span>
      </p>
    </motion.div>
  )
}
