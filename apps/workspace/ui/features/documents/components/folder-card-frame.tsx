'use client'

import type { JSX, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { rovingKey, useRovingItem } from '../hooks/use-roving-focus'
import { opensInNewTabOnMiddleClick } from '../lib/explorer-link'

export const FOLDER_WELL = 'flex h-9 shrink-0 items-center'

export const FOLDER_SHEET = 'rounded-surface bg-sheet shadow-sm'

export function FolderCardFrame({
  folderId,
  name,
  editing,
  onOpen,
  openLabel,
  title,
  pressed,
  children,
}: {
  folderId: string
  name?: string
  editing: boolean
  onOpen: () => void
  openLabel: string
  title?: string
  pressed?: boolean
  children: ReactNode
}): JSX.Element {
  const roving = useRovingItem(rovingKey('folder', folderId), name)
  if (editing) return <div className={cn(FOLDER_SHEET, 'flex h-full w-full flex-row items-center text-left')}>{children}</div>
  return (
    <div className={cn(FOLDER_SHEET, 'relative flex h-full w-full flex-row items-center text-left transition-colors duration-quick ease-out group-hover:bg-sheet-hover motion-reduce:transition-none')}>
      {children}
      <button data-attr="files-open"
        type="button"
        {...roving}
        onClick={onOpen}
        onAuxClick={opensInNewTabOnMiddleClick({ folderId })}
        aria-label={openLabel}
        title={title}
        aria-pressed={pressed}
        className="absolute inset-0 rounded-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
    </div>
  )
}
