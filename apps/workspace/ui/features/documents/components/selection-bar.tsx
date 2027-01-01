'use client'

import type { JSX } from 'react'
import { Copy, Download, FolderInput, MoreHorizontal, Trash2, X } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export interface SelectionBarProps {
  count: number
  total: number
  more?: boolean
  onSelectAll: () => void
  onMove: () => void
  onCopy?: () => void
  onDelete?: () => void
  onDone: () => void
  canMove: boolean
  onDownloadZip?: () => void
}

export function SelectionBar({
  count,
  total,
  more = false,
  onSelectAll,
  onMove,
  onCopy,
  onDelete,
  onDone,
  canMove,
  onDownloadZip,
}: SelectionBarProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const allPicked = count >= total && !more
  return (
    <div
      className="bg-sheet shadow-md rounded-overlay mx-4 mb-[max(1rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))] shrink-0 py-2 md:mx-8 md:max-w-[1216px] @min-[90rem]/section:mx-auto!"
      data-testid="selection-bar"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        onDone()
      }}
    >
      <div className="flex items-center gap-3 px-4" /* presses 12px apart, as every bar */>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="-ml-2.5"
        onClick={onDone}
        aria-label={t('selection.done')}
        data-testid="selection-done"
      >
        <X aria-hidden />
      </Button>
      {/* The count, and „Alle auswählen“ as a text press after it, under it on a phone, so the move keeps its word. */}
      <div className="flex min-w-0 flex-1 items-center gap-x-3 phone:flex-col phone:items-start">
        <p
          className="whitespace-nowrap text-sm font-medium tabular-nums"
          role="status"
          data-testid="selection-count"
        >
          {t('selection.count', { count })}
        </p>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="text-muted-foreground hover:text-foreground aria-disabled:hover:text-muted-foreground h-auto px-0 py-0 text-xs font-normal aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:no-underline"
          onClick={allPicked ? undefined : onSelectAll}
          aria-disabled={allPicked}
          data-testid="selection-all"
        >
          {t('selection.all')}
        </Button>
      </div>
      {canMove && (
        <Button
          type="button"
          size="sm"
          className="gap-2"
          onClick={onMove}
          disabled={count === 0}
          data-testid="selection-move"
        >
          <FolderInput className="size-4" aria-hidden />
          {t('selection.move')}
        </Button>
      )}
      {onCopy && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="gap-2 max-md:hidden"
          onClick={onCopy}
          disabled={count === 0}
          data-testid="selection-copy"
          data-attr="files-selection-copy"
        >
          <Copy className="size-4" aria-hidden />
          {t('selection.copy')}
        </Button>
      )}
      {onDownloadZip && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="gap-2 max-md:hidden"
          onClick={onDownloadZip}
          disabled={count === 0}
          data-testid="selection-download-zip"
          data-attr="document-zip-download"
        >
          <Download className="size-4" aria-hidden />
          {t('zipDownload.action')}
        </Button>
      )}
      {onDelete && (
        <Button
          type="button"
          size="sm"
          variant="destructive"
          className="gap-2 max-md:hidden"
          onClick={onDelete}
          disabled={count === 0}
          data-testid="selection-delete"
          data-attr="files-selection-delete"
        >
          <Trash2 className="size-4" aria-hidden />
          {t('bulkDelete.action')}
        </Button>
      )}
      {(onCopy || onDownloadZip || onDelete) && (
        <div className="md:hidden">
          <ActionMenu
            mode="dropdown"
            side="top"
            entries={[
              ...(onCopy
                ? [
                    {
                      type: 'item' as const,
                      id: 'selection-copy',
                      label: t('selection.copy'),
                      icon: Copy,
                      disabled: count === 0,
                      onSelect: onCopy,
                      testId: 'selection-more-copy',
                      attr: 'files-selection-copy',
                    },
                  ]
                : []),
              ...(onDownloadZip
                ? [
                    {
                      type: 'item' as const,
                      id: 'selection-download-zip',
                      label: t('zipDownload.action'),
                      icon: Download,
                      disabled: count === 0,
                      onSelect: onDownloadZip,
                      testId: 'selection-more-download-zip',
                      attr: 'document-zip-download',
                    },
                  ]
                : []),
              ...(onDelete
                ? [
                    {
                      type: 'item' as const,
                      id: 'selection-delete',
                      label: t('bulkDelete.action'),
                      icon: Trash2,
                      variant: 'destructive' as const,
                      disabled: count === 0,
                      onSelect: onDelete,
                      testId: 'selection-more-delete',
                      attr: 'files-selection-delete',
                    },
                  ]
                : []),
            ]}
            trigger={
              <Button type="button" variant="ghost" size="icon" aria-label={t('zipDownload.more')} data-testid="selection-more">
                <MoreHorizontal aria-hidden />
              </Button>
            }
          />
        </div>
      )}
      </div>
    </div>
  )
}
