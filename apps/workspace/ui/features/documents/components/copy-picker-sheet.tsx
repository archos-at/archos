'use client'

import { createContext, useContext, useMemo, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { sameCopyTarget, type CopyTarget, type CopyTargetOption } from '@/lib/projects/document-copy-runs/types'
import { useCopyTargets, useShelfFolders } from '../hooks/use-copy-shelves'
import { copyTargetKey, copyTargetOfOption, type CopyPlace } from '../lib/copy-shelf'
import { sortedFolderDestinations, type FolderDestination } from '../lib/folder-path-label'
import { FolderCreateContext, insideNewFolderForm } from './folder-picker-create'
import { FolderPickerList } from './folder-picker-sheet'

export interface CopyHere {
  target: CopyTarget
  takes: 'everything' | 'pages' | 'nothing'
}

export const CopyHereContext = createContext<CopyHere | null>(null)

const HERE = 'here'

export interface CopyPickerSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  destinations: readonly FolderDestination[]
  pagesOnly: boolean
  onCloseAutoFocus?: (event: Event) => void
  onPick: (folderId: string | null, label: string, place?: CopyPlace) => void
}

const takesPagesOnly = (option: CopyTargetOption): boolean => option.scope === 'office_shelf' && option.takes === 'pages'

function useOptionLabel(): (option: CopyTargetOption) => string {
  const t = useTranslations(filesCopy)
  return (option) =>
    option.scope === 'project' ? option.name : t(option.scope === 'office_shelf' ? 'copyRun.officeShelf' : 'copyRun.personalShelf')
}

function hereLabel(here: CopyTarget, t: ReturnType<typeof useTranslations>): string {
  if (here.scope === 'project') return t('copyRun.thisProject')
  return t(here.scope === 'office_shelf' ? 'copyRun.officeShelf' : 'copyRun.personalShelf')
}

export function CopyPickerSheet({ open, onOpenChange, title, description, onCloseAutoFocus, ...body }: CopyPickerSheetProps): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-3"
        closeLabel={t('picker.close')}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (insideNewFolderForm(event.target)) event.preventDefault()
        }}
        data-testid="folder-picker"
      >
        <DialogHeader>
          <DialogTitle className="pr-10 text-base leading-snug">{title}</DialogTitle>
          <DialogDescription className="sr-only">{description ?? t('picker.description')}</DialogDescription>
        </DialogHeader>
        {open && <CopyPickerBody {...body} />}
      </DialogContent>
    </Dialog>
  )
}

function CopyPickerBody({ destinations, pagesOnly, onPick }: Pick<CopyPickerSheetProps, 'destinations' | 'pagesOnly' | 'onPick'>): JSX.Element {
  const t = useTranslations(filesCopy)
  const here = useContext(CopyHereContext)
  const labelOf = useOptionLabel()
  const { targets, failed, retry } = useCopyTargets(here !== null)
  const others = useMemo(
    () => (here && targets ? targets.filter((option) => !sameCopyTarget(copyTargetOfOption(option), here.target) && (pagesOnly || !takesPagesOnly(option))) : []),
    [here, targets, pagesOnly]
  )
  const staysHere = here === null || here.takes === 'everything' || (pagesOnly && here.takes === 'pages')
  const [picked, setPicked] = useState<string | null>(staysHere ? HERE : null)
  const chosen = picked ?? (others[0] ? copyTargetKey(copyTargetOfOption(others[0])) : '')
  const option = others.find((candidate) => copyTargetKey(copyTargetOfOption(candidate)) === chosen) ?? null
  const shelf = useShelfFolders(option ? copyTargetOfOption(option) : null)
  const shelfDestinations = useMemo(() => sortedFolderDestinations(shelf?.folders ?? []), [shelf?.folders])

  const switcher = failed ? (
    <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 px-2 text-sm" role="status">
      <span>{t('copyRun.shelvesLoadError')}</span>
      <Button variant="link" size="sm" onClick={retry} data-testid="copy-shelves-retry" data-attr="files-copy-shelves-retry">
        {t('copyRun.shelvesRetry')}
      </Button>
    </div>
  ) : here && (others.length > 0 || targets === null) && (
    <Select value={chosen} onValueChange={setPicked} disabled={targets === null}>
      <SelectTrigger aria-label={t('copyRun.shelfLabel')} data-testid="copy-shelf-switcher" data-attr="files-copy-shelf">
        <SelectValue placeholder={targets === null ? t('copyRun.shelvesLoading') : t('copyRun.shelfLabel')} />
      </SelectTrigger>
      <SelectContent>
        {staysHere && <SelectItem value={HERE}>{hereLabel(here.target, t)}</SelectItem>}
        {others.map((candidate) => {
          const key = copyTargetKey(copyTargetOfOption(candidate))
          return (
            <SelectItem key={key} value={key} data-testid={`copy-shelf-${key}`}>
              {labelOf(candidate)}
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )

  if (!option || !shelf) {
    return (
      <div className="flex flex-col gap-3">
        {switcher}
        {chosen === HERE && <FolderPickerList destinations={destinations} onPick={(folderId, label) => onPick(folderId, label)} />}
      </div>
    )
  }
  const place: CopyPlace = { target: copyTargetOfOption(option), shelfName: labelOf(option) }
  return (
    <div className="flex flex-col gap-3">
      {switcher}
      {shelf.error ? (
        <p className="text-muted-foreground px-2 py-6 text-center text-sm">{t('copyRun.foldersLoadError')}</p>
      ) : (
        <FolderCreateContext.Provider value={shelf.loading || takesPagesOnly(option) ? null : shelf.folderCreate}>
          <FolderPickerList
            key={chosen}
            destinations={shelfDestinations}
            pending={shelf.loading}
            canPick={shelf.folderCreate.mayCreateIn}
            onPick={(folderId, label) => onPick(folderId, folderId ? `${place.shelfName} / ${label}` : place.shelfName, place)}
          />
        </FolderCreateContext.Provider>
      )}
    </div>
  )
}
