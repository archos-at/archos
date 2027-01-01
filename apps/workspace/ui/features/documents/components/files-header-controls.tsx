'use client'

import type { JSX, ReactNode, Ref } from 'react'
import { useState } from 'react'
import Link from 'next/link'
import { MoreHorizontal, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, Trash2 } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import { SectionLevelTools, useSectionToolTier } from '@/components/shell/project-section-frame'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { FileView } from '../hooks/use-view-preference'
import { FileSearchField, TOOL_ROW_SEARCH_CLASS } from './file-search-bar'
import type { FileFilterMenuProps } from './file-filter-menu'

export interface FilesHeaderControlsProps {
  phone: boolean
  view: FileView
  onViewChange: (view: FileView) => void
  binHref?: string
  renderFilter: (anchored?: FileFilterMenuProps['anchored']) => ReactNode
  filterCount?: number
  search: {
    value: string
    onChange: (value: string) => void
    onSubmit: () => void
    onClear: () => void
    onStepIn?: () => void
    placeholder?: string
    within?: ReactNode
  }
  add?: ReactNode
  tree?: { shown: boolean; onShownChange: (next: boolean) => void }
  levelEntries?: readonly ActionMenuEntry[]
  moreRef?: Ref<HTMLButtonElement>
  advancedEntries?: readonly ActionMenuEntry[]
}

export function FilesHeaderControls({
  phone,
  view,
  onViewChange,
  binHref,
  renderFilter,
  filterCount = 0,
  search,
  add,
  tree,
  levelEntries,
  moreRef,
  advancedEntries,
}: FilesHeaderControlsProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const tier = useSectionToolTier()
  const [filterOpen, setFilterOpen] = useState(false)
  const choose = (value: string): void => {
    if (value === 'cards' || value === 'list') onViewChange(value)
  }
  const viewChoice: ActionMenuEntry = {
    type: 'radio-group',
    value: view,
    onValueChange: choose,
    items: [
      { value: 'cards', label: t('workspace.view.cards'), testId: 'files-view-cards' },
      { value: 'list', label: t('workspace.view.list'), testId: 'files-view-list' },
    ],
  }
  const searchField = (className: string): JSX.Element => (
    <FileSearchField
      className={className}
      size={phone ? 'default' : 'sm'}
      value={search.value}
      onChange={search.onChange}
      onSubmit={search.onSubmit}
      onClear={search.onClear}
      onStepIn={search.onStepIn}
      placeholder={!phone && search.placeholder ? search.placeholder : t('browser.searchPlaceholder')}
      searchLabel={t('browser.searchLabel')}
      resetLabel={t('browser.resetSearch')}
    />
  )

  if (phone) {
    const entries: ActionMenuEntry[] = [
      ...(levelEntries && levelEntries.length > 0 ? [...levelEntries, { type: 'separator' as const }] : []),
      viewChoice,
      ...(binHref
        ? [
            { type: 'separator' as const },
            {
              type: 'item' as const,
              id: 'bin',
              label: t('workspace.openBin'),
              icon: Trash2,
              href: binHref,
              testId: 'files-open-bin',
              attr: 'bin-open',
            },
          ]
        : []),
      ...(advancedEntries && advancedEntries.length > 0 ? [{ type: 'separator' as const }, ...advancedEntries] : []),
    ]
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="files-controls">
        {searchField('min-w-0 flex-1')}
        {renderFilter()}
        <ActionMenu
          mode="dropdown"
          entries={entries}
          trigger={
            <Button ref={moreRef} type="button" variant="secondary" size="icon" aria-label={t('workspace.more')} data-testid="files-more">
              <MoreHorizontal aria-hidden />
            </Button>
          }
        />
        {search.within && <div className="basis-full">{search.within}</div>}
      </div>
    )
  }

  const narrow = tier === 'narrow'
  const more: ActionMenuEntry[] = [
    { type: 'label', label: t('workspace.view.label') },
    viewChoice,
    ...(tree
      ? [
          {
            type: 'item' as const,
            id: 'folder-tree',
            label: t(tree.shown ? 'folders.treeHide' : 'folders.treeShow'),
            icon: tree.shown ? PanelLeftClose : PanelLeftOpen,
            onSelect: () => tree.onShownChange(!tree.shown),
            testId: 'folder-tree-toggle',
            attr: 'files-tree-column',
          },
        ]
      : []),
    { type: 'separator' },
    {
      type: 'item',
      id: 'filter',
      label: t('filters.menuItem'),
      hint: filterCount > 0 ? t('filters.labelActive', { count: filterCount }) : undefined,
      icon: SlidersHorizontal,
      onSelect: () => setFilterOpen(true),
      testId: 'files-filter-open',
    },
    ...(advancedEntries && advancedEntries.length > 0 ? [{ type: 'separator' as const }, ...advancedEntries] : []),
  ]
  const moreTrigger = (
    <ActionMenu
      mode="dropdown"
      entries={more}
      trigger={
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          className="relative"
          aria-label={filterCount > 0 ? t('filters.moreActive', { count: filterCount }) : t('workspace.more')}
          data-testid="files-more"
        >
          <MoreHorizontal aria-hidden />
          {filterCount > 0 && <CountPill tone="attention" aria-hidden className="absolute -right-1.5 -top-1.5" count={filterCount} />}
        </Button>
      }
    />
  )
  return (
    <div className={cn('flex min-w-0 flex-1 items-center', narrow ? 'gap-2' : 'gap-3')} data-testid="files-controls">
      {searchField(TOOL_ROW_SEARCH_CLASS)}
      {search.within}
      <div className={cn('ml-auto flex shrink-0 items-center', narrow ? 'gap-2' : 'gap-3')}>
        <SectionLevelTools />
        {binHref && (
          <Button asChild variant="secondary" size="icon-sm" aria-label={t('workspace.openBin')} title={t('workspace.openBin')}>
            <Link href={binHref} scroll={false} data-testid="files-open-bin" data-attr="bin-open">
              <Trash2 />
            </Link>
          </Button>
        )}
        {add}
        {renderFilter({ anchor: moreTrigger, open: filterOpen, onOpenChange: setFilterOpen })}
      </div>
    </div>
  )
}
