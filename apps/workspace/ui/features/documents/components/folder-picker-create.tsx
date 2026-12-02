'use client'

import { createContext, useState, type JSX } from 'react'
import { FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export interface FolderCreate {
  create: (name: string, parentId: string | null) => Promise<{ id: string } | null>
  mayCreateIn: (folderId: string | null) => boolean
}

export const FolderCreateContext = createContext<FolderCreate | null>(null)

export const NEW_FOLDER_FORM = 'data-picker-new-folder'

export function insideNewFolderForm(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${NEW_FOLDER_FORM}]`) !== null
}

export function NewFolderButton({ onOpen, autoFocus = false }: { onOpen: () => void; autoFocus?: boolean }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="self-start"
      autoFocus={autoFocus}
      onClick={onOpen}
      data-testid="folder-picker-new-folder"
      data-attr="files-picker-new-folder"
    >
      <FolderPlus className="size-4" aria-hidden />
      {t('picker.newFolder')}
    </Button>
  )
}

export function NewFolderForm({
  parentLabel,
  onCreate,
  onCancel,
}: {
  parentLabel: string
  onCreate: (name: string) => Promise<boolean>
  onCancel: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const heading = t('picker.newFolderIn', { parent: parentLabel })

  const commit = async (): Promise<void> => {
    const trimmed = name.trim()
    if (trimmed === '' || busy) return
    setBusy(true)
    const ok = await onCreate(trimmed)
    setBusy(false)
    if (!ok) return
    setName('')
  }

  return (
    <div {...{ [NEW_FOLDER_FORM]: '' }} role="group" aria-label={heading} className="flex flex-col gap-2" data-testid="folder-picker-new-folder-form">
      <p className="text-muted-foreground text-xs">{heading}</p>
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          value={name}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void commit()
            } else if (event.key === 'Escape') onCancel()
          }}
          placeholder={t('folders.namePlaceholder')}
          aria-label={t('folders.newFolderName')}
          aria-busy={busy}
          className="h-8 min-w-0 flex-1"
          data-testid="folder-picker-new-folder-name"
        />
        <Button type="button" size="sm" onClick={() => void commit()} disabled={busy || name.trim() === ''} data-testid="folder-picker-new-folder-create" data-attr="files-picker-new-folder-create">
          {t('picker.create')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy} data-testid="folder-picker-new-folder-cancel">
          {t('picker.cancel')}
        </Button>
      </div>
    </div>
  )
}
