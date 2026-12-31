'use client'

import { useState, type JSX } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DocumentShelf } from '@/lib/documents/shelf'
import type { FolderBinEntry, FolderBinListing } from '@/adapters/api/folder-bin-client'
import type { BinEntryRuns } from '../hooks/use-bin-entry-runs'

export type BinShelfCopy = 'dialogDescription' | 'restoredToRoot' | 'purgeDescription'

export function binShelfCopyKey(shelf: DocumentShelf, key: BinShelfCopy): string {
  switch (shelf.kind) {
    case 'office_shelf':
      return `bin.officeShelf.${key}`
    case 'personal':
      return `bin.personal.${key}`
    case 'project':
      return `bin.${key}`
  }
}

export function restorableIds(entries: readonly FolderBinEntry[]): string[] {
  return entries.filter((entry) => entry.canRestore).map((entry) => entry.folderId)
}

export interface FolderBinToolbarProps {
  listing: FolderBinListing
  picked: ReadonlySet<string>
  onPick: (folderIds: readonly string[]) => void
  runs: BinEntryRuns
}

export function FolderBinToolbar({ listing, picked, onPick, runs }: FolderBinToolbarProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [confirming, setConfirming] = useState(false)
  const restorable = restorableIds(listing.entries)
  const mayEmpty = listing.canPurge && listing.purgeable > 0
  if (restorable.length === 0 && !mayEmpty) return null
  const all = restorable.length > 0 && restorable.every((id) => picked.has(id))
  const busy = runs.working !== null

  return (
    <div className="flex min-h-11 flex-wrap items-center gap-3" data-testid="bin-toolbar">
      {restorable.length > 0 && (
        <label className="text-meta text-muted-foreground flex items-center gap-2 tabular-nums">
          <Checkbox
            checked={all ? true : picked.size > 0 ? 'indeterminate' : false}
            onCheckedChange={() => onPick(all ? [] : restorable)}
            aria-label={t('bin.selectAll')}
            data-testid="bin-select-all"
            data-attr="bin-entries-select-all"
          />
          {picked.size > 0 ? t('bin.selected', { count: picked.size }) : t('bin.selectAll')}
        </label>
      )}
      <div className="ml-auto flex items-center gap-2">
        {picked.size > 0 && (
          <Button
            variant="secondary"
            size="sm"
            className="arrives"
            disabled={busy}
            onClick={() => {
              const ids = [...picked]
              onPick([])
              void runs.restoreMany(ids)
            }}
            data-testid="bin-restore-selected"
            data-attr="bin-entries-restore"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            {t('bin.restoreSelected')}
          </Button>
        )}
        {mayEmpty && (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            disabled={busy}
            onClick={() => setConfirming(true)}
            data-testid="bin-empty"
            data-attr="bin-entries-empty"
          >
            <Trash2 className="size-3.5" aria-hidden />
            {t('bin.emptyBin')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('bin.emptyBinTitle')}
        description={t('bin.emptyBinDescription', { count: listing.purgeable })}
        confirmLabel={t('bin.emptyBinConfirm')}
        cancelLabel={t('bin.cancel')}
        confirmTestId="bin-empty-confirm"
        onConfirm={() => {
          setConfirming(false)
          onPick([])
          void runs.emptyBin(listing.purgeable)
        }}
      />
    </div>
  )
}
