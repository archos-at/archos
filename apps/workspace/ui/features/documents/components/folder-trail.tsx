'use client'

import type { JSX, ReactNode } from 'react'
import { Fragment, useMemo } from 'react'
import { ChevronRight } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { ProjectSectionPlace } from '@/components/shell/project-section-frame'
import { useSectionPlaceRoot } from '@/components/shell/section-place'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { navCopy } from '@/i18n/namespaces/nav'
import type { FolderItem } from '../file-types'
import { opensInNewTabOnMiddleClick } from '../lib/explorer-link'

export function folderPath(folders: FolderItem[], folderId: string | null): FolderItem[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const path: FolderItem[] = []
  let cursor = folderId === null ? undefined : byId.get(folderId)
  while (cursor && path.length <= folders.length) {
    path.unshift(cursor)
    cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId)
  }
  return path
}

export function trailSteps(path: readonly FolderItem[]): { shown: FolderItem[]; hidden: FolderItem[] } {
  const ancestors = path.slice(0, -1)
  if (ancestors.length <= 2) return { shown: ancestors, hidden: [] }
  return { shown: [ancestors[0], ancestors[ancestors.length - 1]], hidden: ancestors.slice(1, -1) }
}

const STEP = 'block max-w-[16rem] truncate rounded-inline hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-quick ease-out'

const Separator = (): JSX.Element => <ChevronRight className="size-3 shrink-0" aria-hidden />

export function FolderPlaceInHeader({
  path,
  onNavigate,
  wrapStep,
  itemCount,
}: {
  itemCount?: number
  path: readonly FolderItem[]
  onNavigate: (folderId: string | null) => void
  wrapStep: (folderId: string | null, label: string, step: ReactNode) => ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const nav = useTranslations(navCopy)
  const current = path[path.length - 1]
  const parent = path.length > 1 ? path[path.length - 2] : null
  const root = useSectionPlaceRoot() ?? nav('sections.files')
  const { shown, hidden } = trailSteps(path)
  const step = (folderId: string | null, label: string): ReactNode =>
    wrapStep(
      folderId,
      label,
      <button type="button" data-attr="files-navigate" className={STEP} title={label} onClick={() => onNavigate(folderId)} onAuxClick={opensInNewTabOnMiddleClick({ folderId })}>
        {label}
      </button>
    )
  const trail = (
    <span className="flex min-w-0 items-center gap-1" data-testid="folder-trail">
      <span className="shrink-0">{step(null, root)}</span>
      {shown.map((folder, index) => (
        <Fragment key={folder.id}>
          <Separator />
          {index === 1 && hidden.length > 0 && (
            <>
              <ActionMenu
                mode="dropdown"
                entries={hidden.map((level) => ({ type: 'item' as const, id: level.id, label: level.name, onSelect: () => onNavigate(level.id) }))}
                trigger={
                  <button type="button" className="hover:text-foreground focus-visible:ring-ring shrink-0 rounded-inline px-0.5 transition-colors duration-quick ease-out focus-visible:ring-2" aria-label={t('folders.hiddenLevels', { count: hidden.length })} title={hidden.map((level) => level.name).join(' › ')} data-testid="folder-trail-more">
                    …
                  </button>
                }
              />
              <Separator />
            </>
          )}
          <span className="min-w-0">{step(folder.id, folder.name)}</span>
        </Fragment>
      ))}
    </span>
  )
  const up = useMemo(
    () => ({ label: t('folders.backTo', { name: parent?.name ?? root }), onSelect: () => onNavigate(parent?.id ?? null) }),
    [t, parent, root, onNavigate]
  )
  const levels = useMemo(
    () =>
      [...path.slice(0, -1)]
        .reverse()
        .map((folder) => ({ id: folder.id, label: folder.name, onSelect: () => onNavigate(folder.id) }))
        .concat({ id: 'root', label: root, onSelect: () => onNavigate(null) }),
    [path, root, onNavigate]
  )
  const count = itemCount === undefined ? undefined : t('folders.items', { count: itemCount })
  return <ProjectSectionPlace title={current.name} trail={trail} levels={levels} up={up} count={count} />
}
