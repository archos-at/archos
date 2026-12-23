'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'
import Link from 'next/link'
import { FolderPlus, LayoutGrid, List, ListTodo, Mail, MoreHorizontal, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, Trash2 } from 'lucide-react'
import { FolderTreeToggle } from './folder-tree-column'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { SectionLevelTools, useSectionNewFolder, useSectionToolTier } from '@/components/shell/project-section-frame'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { NewPage } from '@/hooks/use-new-page-offer'
import type { FileView } from '../hooks/use-view-preference'
import { FileSearchField, TOOL_ROW_SEARCH_CLASS } from './file-search-bar'
import type { FileFilterMenuProps } from './file-filter-menu'
import { NewPageButton } from './new-page-button'

export interface FilesHeaderControlsProps {
  phone: boolean
  view: FileView
  onViewChange: (view: FileView) => void
  binHref?: string
  openPointsHref?: string
  inboundMail?: { href: string; waiting: number | null }
  renderFilter: (compact: boolean, anchored?: FileFilterMenuProps['anchored']) => ReactNode
  filterCount?: number
  search: {
    value: string
    onChange: (value: string) => void
    onSubmit: () => void
    onClear: () => void
    placeholder?: string
    within?: ReactNode
  }
  newPage?: NewPage
  upload?: ReactNode
  tree?: { shown: boolean; onShownChange: (next: boolean) => void }
  moreEntries?: readonly ActionMenuEntry[]
  levelEntries?: readonly ActionMenuEntry[]
  advancedEntries?: readonly ActionMenuEntry[]
}

export function FilesHeaderControls({
  phone,
  view,
  onViewChange,
  binHref,
  openPointsHref,
  inboundMail,
  renderFilter,
  filterCount = 0,
  search,
  newPage,
  upload,
  tree,
  moreEntries,
  levelEntries,
  advancedEntries,
}: FilesHeaderControlsProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const tier = useSectionToolTier()
  const newFolder = useSectionNewFolder()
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
  const viewToggle = (
    <ToggleGroup
      type="single"
      value={view}
      onValueChange={choose}
      segmented
      size="icon-sm" /* 28px squares on the track's 2px: 32px, the search field's and Hochladen's height */
      aria-label={t('workspace.view.label')}
    >
      <ToggleGroupItem value="cards" aria-label={t('workspace.view.cards')} title={t('workspace.view.cards')}>
        <LayoutGrid />
      </ToggleGroupItem>
      <ToggleGroupItem value="list" aria-label={t('workspace.view.list')} title={t('workspace.view.list')}>
        <List />
      </ToggleGroupItem>
    </ToggleGroup>
  )
  const moreMenu = (entries: readonly ActionMenuEntry[], testId: string): JSX.Element => (
    <ActionMenu
      mode="dropdown"
      entries={[...entries]}
      trigger={
        <Button type="button" variant="secondary" size="icon" aria-label={t('workspace.more')} data-testid={testId}>
          <MoreHorizontal aria-hidden />
        </Button>
      }
    />
  )
  const searchField = (className: string): JSX.Element => (
    <FileSearchField
      className={className}
      size={phone ? 'default' : 'sm'}
      value={search.value}
      onChange={search.onChange}
      onSubmit={search.onSubmit}
      onClear={search.onClear}
      placeholder={!phone && search.placeholder ? search.placeholder : t('browser.searchPlaceholder')}
      searchLabel={t('browser.searchLabel')}
      resetLabel={t('browser.resetSearch')}
    />
  )

  if (phone) {
    const entries: ActionMenuEntry[] = [
      ...(levelEntries && levelEntries.length > 0 ? [...levelEntries, { type: 'separator' as const }] : []),
      viewChoice,
      ...(openPointsHref
        ? [
            { type: 'separator' as const },
            {
              type: 'item' as const,
              id: 'open-points',
              label: t('openPoints.open'),
              icon: ListTodo,
              href: openPointsHref,
              testId: 'files-open-points',
            },
          ]
        : []),
      ...(inboundMail
        ? [
            { type: 'separator' as const },
            {
              type: 'item' as const,
              id: 'inbound-mail',
              label: t('inboundMail.open'),
              hint: inboundMail.waiting ? t('inboundMail.waitingLine', { count: inboundMail.waiting }) : undefined,
              icon: Mail,
              href: inboundMail.href,
              testId: 'files-inbound-mail',
            },
          ]
        : []),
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
      ...(moreEntries && moreEntries.length > 0 ? [{ type: 'separator' as const }, ...moreEntries] : []),
      ...(advancedEntries && advancedEntries.length > 0 ? [{ type: 'separator' as const }, ...advancedEntries] : []),
    ]
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="files-controls">
        {searchField('min-w-0 flex-1')}
        {renderFilter(true)}
        {moreMenu(entries, 'files-more')}
        {search.within && <div className="basis-full">{search.within}</div>}
      </div>
    )
  }

  if (tier !== null) {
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
      ...(newFolder
        ? [{ type: 'item' as const, id: 'new-folder', label: t('folders.newFolder'), icon: FolderPlus, onSelect: newFolder, testId: 'files-new-folder' }]
        : []),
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
            size="icon"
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
      <div className={cn('flex min-w-0 flex-1 items-center [&_[data-slot=button]]:text-sm', narrow ? 'gap-2' : 'gap-3')} data-testid="files-controls">
        {searchField(TOOL_ROW_SEARCH_CLASS)}
        {search.within}
        <div className={cn('ml-auto flex shrink-0 items-center', narrow ? 'gap-2' : 'gap-3')}>
          <SectionLevelTools />
          {binHref && (
            <Button asChild variant="secondary" size="icon" aria-label={t('workspace.openBin')} title={t('workspace.openBin')}>
              <Link href={binHref} scroll={false} data-testid="files-open-bin" data-attr="bin-open">
                <Trash2 />
              </Link>
            </Button>
          )}
          {newPage && <NewPageButton newPage={newPage} glyphOnly={narrow} attr="files-new-page" />}
          {upload}
          {renderFilter(true, { anchor: moreTrigger, open: filterOpen, onOpenChange: setFilterOpen })}
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-3 [&_[data-slot=button]]:text-sm" data-testid="files-controls">
      {tree && <FolderTreeToggle shown={tree.shown} onShownChange={tree.onShownChange} />}
      {viewToggle}
      {/* The open Anmerkungen of every document, for the Jour fixe: a page of its own, as the Papierkorb is. */}
      {openPointsHref && (
        <Button asChild variant="ghost" size="sm">
          <Link href={openPointsHref} data-testid="files-open-points">
            <ListTodo />
            {t('openPoints.open')}
          </Link>
        </Button>
      )}
      {/* Mail sent to the project's address, waiting until a person files it (ADR-0137). */}
      {inboundMail && (
        <Button asChild variant="ghost" size="sm">
          <Link
            href={inboundMail.href}
            data-testid="files-inbound-mail"
          >
            <Mail />
            {t('inboundMail.open')}
            {/* The name is the content, the visible words first (WCAG 2.5.3, label in name): an aria-label over
                „E-Mail-Eingang“ and the pill's figure never matched the text a speech user reads off the screen. */}
            {inboundMail.waiting ? (
              <>
                <CountPill count={inboundMail.waiting} tone="muted" aria-hidden />
                <span className="sr-only"> {t('inboundMail.waitingAria', { count: inboundMail.waiting })}</span>
              </>
            ) : null}
          </Link>
        </Button>
      )}
      {/* The Papierkorb: deleted folders, restorable until their purge (ADR-0088). */}
      {binHref && (
        <Button asChild variant="ghost" size="icon" aria-label={t('workspace.openBin')} title={t('workspace.openBin')}>
          <Link href={binHref} data-testid="files-open-bin" data-attr="bin-open">
            <Trash2 />
          </Link>
        </Button>
      )}
      {renderFilter(false)}
      {searchField('w-full sm:w-64 lg:w-72')}
      {search.within}
      {newPage && <NewPageButton newPage={newPage} attr="files-new-page" />}
      {upload}
      {advancedEntries && advancedEntries.length > 0 && moreMenu(advancedEntries, 'files-advanced')}
    </div>
  )
}
