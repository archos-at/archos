'use client'

import { Fragment, useRef, useState, type JSX, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { BookUp, Camera, FolderPlus, FolderUp, Images, Mail, MailPlus, NotebookText, Upload, type LucideIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemText,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { NewPage } from '@/hooks/use-new-page-offer'
import { useTranslations } from '@/i18n'
import { captureCopy } from '@/i18n/namespaces/capture'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'

export interface AddMenuFiles {
  pickFiles: () => void
  /** Left out where the device has no folder picker. */
  pickFolder?: () => void
  isUploading: boolean
  photos?: { unavailable: string | null; takePhoto: () => void; pickPhotos: () => void }
  importPages?: () => void
  sendByMail?: () => void
  importMailArchive?: () => void
  limits: ReactNode
}

interface Entry {
  id: string
  icon: LucideIcon
  title: string
  hint?: string
  disabled?: boolean
  attr?: string
  choose: () => void
}

/** What can be added where the reader stands, in one order on every device; what they may not add is left out. */
export function AddMenu({ trigger, newPage, onNewFolder, files }: { trigger: ReactNode; newPage?: NewPage; onNewFolder?: () => void; files?: AddMenuFiles }): JSX.Element {
  const t = useTranslations(filesCopy)
  const tCapture = useTranslations(captureCopy)
  const tPages = useTranslations(pagesCopy)
  const [open, setOpen] = useState(false)
  const movesFocus = useRef(false)

  const startPage = (page: NewPage): void => {
    movesFocus.current = true
    flushSync(() => setOpen(false))
    void page.create()
  }
  const startFolder = (ask: () => void): void => {
    movesFocus.current = true
    ask()
  }

  const made: Entry[] = [
    ...(newPage ? [{ id: 'files-new-page', attr: 'files-new-page', icon: NotebookText, title: t('add.page'), disabled: newPage.creating, choose: () => startPage(newPage) }] : []),
    ...(onNewFolder ? [{ id: 'files-new-folder', attr: 'files-new-folder', icon: FolderPlus, title: t('add.folder'), choose: () => startFolder(onNewFolder) }] : []),
  ]
  const photos = files?.photos
  const taken: Entry[] = photos
    ? [
        { id: 'project-upload-camera-item', icon: Camera, title: tCapture('attach.takePhoto'), hint: tCapture('photos.folderDestination'), disabled: photos.unavailable !== null || files.isUploading, choose: photos.takePhoto },
        { id: 'project-upload-library-item', icon: Images, title: tCapture('attach.photoLibrary'), hint: tCapture('attach.photoLibraryHint'), disabled: photos.unavailable !== null || files.isUploading, choose: photos.pickPhotos },
      ]
    : []
  const uploaded: Entry[] = files
    ? [
        { id: 'project-upload-files-item', icon: Upload, title: t('upload.uploadFiles'), disabled: files.isUploading, choose: files.pickFiles },
        ...(files.pickFolder ? [{ id: 'project-upload-folder-item', icon: FolderUp, title: t('upload.uploadFolder'), disabled: files.isUploading, choose: files.pickFolder }] : []),
      ]
    : []
  const imported: Entry[] = files?.importPages
    ? [{ id: 'files-upload-import-pages', attr: 'files-upload-import-pages', icon: BookUp, title: tPages('import.menu'), hint: tPages('import.menuHint'), choose: files.importPages }]
    : []
  const mailed: Entry[] = [
    ...(files?.sendByMail ? [{ id: 'project-upload-send-by-mail', icon: MailPlus, title: t('inboundMail.sendByMail'), hint: t('inboundMail.sendByMailHint'), choose: files.sendByMail }] : []),
    ...(files?.importMailArchive ? [{ id: 'project-upload-import-mail-archive', icon: Mail, title: t('upload.importMailArchive'), hint: t('upload.importMailArchiveHint'), choose: files.importMailArchive }] : []),
  ]
  const groups = [
    { id: 'made', entries: made },
    { id: 'taken', entries: taken, note: photos?.unavailable },
    { id: 'uploaded', entries: uploaded },
    { id: 'imported', entries: imported },
    { id: 'mailed', entries: mailed, label: t('upload.mails') },
  ].filter(({ entries }) => entries.length > 0)

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild data-attr="files-add" data-testid="files-add">
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-72 max-w-[calc(100vw-2rem)]"
        onCloseAutoFocus={(event) => {
          if (movesFocus.current) event.preventDefault()
          movesFocus.current = false
        }}
      >
        {groups.map(({ id, entries, label, note }, index) => (
          <Fragment key={id}>
            {index > 0 && <DropdownMenuSeparator />}
            {label && <DropdownMenuLabel>{label}</DropdownMenuLabel>}
            {entries.map(({ id: testId, icon: Icon, title, hint, disabled, attr, choose }) => (
              <DropdownMenuItem key={testId} disabled={disabled} onSelect={choose} data-attr={attr} data-testid={testId}>
                <Icon className="size-4" aria-hidden />
                {hint ? <DropdownMenuItemText title={title} hint={hint} /> : title}
              </DropdownMenuItem>
            ))}
            {note && (
              <p className="text-muted-foreground px-2.5 pb-1.5 pt-0.5 text-xs leading-snug" role="note">
                {note}
              </p>
            )}
          </Fragment>
        ))}
        {files && (
          <>
            <DropdownMenuSeparator />
            <p className="text-muted-foreground px-2.5 pb-1.5 pt-1 text-xs leading-snug" role="note" data-testid="project-upload-limits">
              {files.limits}
            </p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
