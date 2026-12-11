'use client'

import { useRef, useState, type ChangeEvent, type FC, type RefObject } from 'react'
import { Camera, FileText, Gauge, Images, Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemText,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { EffortDialHandle } from '@/features/chat/components/effort-dial'
import { useCoarsePointer } from '@/features/documents/hooks/use-coarse-pointer'
import { useTranslations } from '@/i18n'
import { captureCopy } from '@/i18n/namespaces/capture'
import { researchCopy } from '@/i18n/namespaces/research'
import { documentsOnlyAccept, type PhotoIntake } from '@/features/documents/lib/site-photo'

export type AttachSource = 'camera' | 'picker'

export interface ComposerAttachProps {
  acceptedTypes: string
  photos: PhotoIntake
  disabled: boolean
  title: string
  personal: boolean
  onFiles: (files: File[], source: AttachSource) => void
  effort?: RefObject<EffortDialHandle | null>
}

export const ComposerAttach: FC<ComposerAttachProps> = ({
  acceptedTypes,
  photos,
  disabled,
  title,
  personal,
  onFiles,
  effort,
}) => {
  const t = useTranslations(researchCopy)
  const tCapture = useTranslations(captureCopy)
  const touch = useCoarsePointer()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const libraryInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const paperclipRef = useRef<HTMLButtonElement>(null)
  const [effortEntry, setEffortEntry] = useState<string | null>(null)
  const effortChosen = useRef(false)

  const handleChange = (source: AttachSource) => (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length > 0) onFiles(files, source)
  }

  const documentsAccept = touch ? documentsOnlyAccept(acceptedTypes) : acceptedTypes
  const paperclip = (
    <Button
      ref={paperclipRef}
      variant="ghost"
      size="icon"
      className="text-subtle size-[34px] rounded-lg"
      disabled={disabled}
      aria-label={t('inputArea.attachFiles')}
      title={title}
      onClick={touch ? undefined : () => fileInputRef.current?.click()}
      data-testid="composer-attach"
    >
      <Paperclip className="size-4" aria-hidden="true" />
    </Button>
  )

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={documentsAccept}
        className="hidden"
        tabIndex={-1}
        onChange={handleChange('picker')}
        data-testid="composer-file-input"
      />
      {photos.available && (
        <>
          <input
            ref={libraryInputRef}
            type="file"
            multiple
            accept={photos.accept}
            className="hidden"
            tabIndex={-1}
            onChange={handleChange('picker')}
            data-testid="composer-library-input"
          />
          {/* Explicit image types, never `image/*`, so iOS hands over JPEG
              (see `site-photo.ts`); `capture` opens the rear camera directly. */}
          <input
            ref={cameraInputRef}
            type="file"
            accept={photos.accept}
            capture="environment"
            className="hidden"
            tabIndex={-1}
            onChange={handleChange('camera')}
            data-testid="composer-camera-input"
          />
        </>
      )}

      {touch ? (
        <DropdownMenu
          onOpenChange={(open) => {
            if (open) setEffortEntry(effort?.current?.menuEntry() ?? null)
          }}
        >
          <DropdownMenuTrigger asChild disabled={disabled}>
            {paperclip}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="end"
            sideOffset={8}
            aria-label={tCapture('attach.menuLabel')}
            className="w-72 max-w-[calc(100vw-2rem)]"
            data-testid="composer-attach-menu"
            onCloseAutoFocus={(event) => {
              if (!effortChosen.current) return
              effortChosen.current = false
              event.preventDefault()
              if (paperclipRef.current) effort?.current?.openFrom(paperclipRef.current)
            }}
          >
            <DropdownMenuItem
              disabled={!photos.available}
              onSelect={() => cameraInputRef.current?.click()}
              data-testid="composer-attach-camera"
            >
              <Camera aria-hidden="true" />
              <DropdownMenuItemText
                title={tCapture('attach.takePhoto')}
                hint={tCapture('attach.takePhotoHint')}
              />
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!photos.available}
              onSelect={() => libraryInputRef.current?.click()}
              data-testid="composer-attach-library"
            >
              <Images aria-hidden="true" />
              <DropdownMenuItemText
                title={tCapture('attach.photoLibrary')}
                hint={tCapture('attach.photoLibraryHint')}
              />
            </DropdownMenuItem>
            {!photos.available && (
              <p
                className="text-muted-foreground px-2.5 pb-1.5 pt-0.5 text-xs leading-snug"
                role="note"
              >
                {tCapture(
                  photos.reason === 'vlm-unavailable'
                    ? 'photos.unavailableVision'
                    : 'photos.unavailableNotEnabled'
                )}
              </p>
            )}
            <DropdownMenuItem
              onSelect={() => fileInputRef.current?.click()}
              data-testid="composer-attach-file"
            >
              <FileText aria-hidden="true" />
              <DropdownMenuItemText
                title={tCapture('attach.chooseFile')}
                hint={tCapture('attach.chooseFileHint')}
              />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <p className="text-muted-foreground px-2.5 py-1.5 text-xs leading-snug">
              {tCapture(personal ? 'attach.destinationPersonalChat' : 'attach.destinationChat')}
            </p>
            {effortEntry && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => {
                    effortChosen.current = true
                  }}
                  data-testid="composer-attach-effort"
                >
                  <Gauge aria-hidden="true" />
                  <DropdownMenuItemText title={effortEntry} />
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        paperclip
      )}
    </>
  )
}
