'use client'

import type { JSX, ReactNode } from 'react'
import { Columns2, Hash, History, Layers, ListChecks, MessageSquarePlus, MousePointer2, Sparkles, SquareStack, type LucideIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ToolbarIconButton } from '@/components/ui/floating-toolbar'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import { cn } from '@/lib/utils'

export interface SheetCompareChoices {
  older: { name: string; onPick: () => void } | null
  other: (() => void) | null
  list: (() => void) | null
}

export interface SheetLayers {
  rooms: boolean
  roomsReady: boolean
  onRooms: (on: boolean) => void
}

export type SheetDockTool = 'select' | 'count' | 'comment' | 'ask'

export function SheetDock({
  tool,
  onTool,
  canComment,
  commentOnlyCurrent = false,
  canAsk,
  compare,
  layers,
  touch = false,
}: {
  tool: SheetDockTool | null
  onTool: (tool: SheetDockTool) => void
  canComment: boolean
  commentOnlyCurrent?: boolean
  canAsk: boolean
  compare: SheetCompareChoices
  layers: SheetLayers
  touch?: boolean
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const tf = useTranslations(filesCopy)
  const label = (text: string) => <span className={cn(touch ? 'text-meta font-medium' : '@max-5xl:sr-only')}>{text}</span>
  const shape = cn(
    'w-auto gap-1.5 px-2 text-xs font-medium @max-5xl:w-7 @max-5xl:px-0',
    'aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:text-background',
    touch && 'h-12 min-w-11 flex-col gap-0.5 px-1 @max-5xl:w-auto @max-5xl:px-1 pointer-coarse:size-auto pointer-coarse:h-12 pointer-coarse:min-w-11'
  )
  const press = (key: SheetDockTool, Icon: LucideIcon, text: string, off: string | null = null) => (
    <ToolbarIconButton
      key={key}
      aria-pressed={tool === key}
      aria-label={text}
      aria-disabled={off ? true : undefined}
      title={off ?? text}
      data-testid={`sheet-dock-${key}`}
      data-attr={`review-dock-${key}`}
      className={cn(shape, off && 'opacity-50 hover:bg-transparent')}
      onClick={() => (off ? undefined : onTool(key))}
    >
      <Icon aria-hidden />
      {label(text)}
    </ToolbarIconButton>
  )
  const menu = (key: string, Icon: LucideIcon, text: string, content: ReactNode, badge?: number) => (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarIconButton aria-label={text} title={text} data-testid={`sheet-dock-${key}`} data-attr={`review-dock-${key}`} className={cn(shape, 'data-[state=open]:bg-accent data-[state=open]:text-foreground')}>
          <Icon aria-hidden />
          {label(text)}
          {badge ? (
            <span className="bg-foreground text-background text-meta min-w-4 rounded-full px-1 tabular-nums" aria-hidden data-testid={`sheet-dock-${key}-count`}>
              {badge}
            </span>
          ) : null}
        </ToolbarIconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="center" sideOffset={10} className="w-72">
        {content}
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const item = (Icon: LucideIcon, title: string, hint: string | null, onSelect: () => void, kind: 'older' | 'other' | 'list') => (
    <DropdownMenuItem key={kind} onSelect={onSelect} data-testid={`sheet-compare-${kind}`} data-attr={`review-compare-${kind}`} className="items-start gap-2.5 py-2">
      <Icon className="text-muted-foreground mt-0.5 size-4" aria-hidden />
      <span className="flex min-w-0 flex-col">
        <span className="text-name">{title}</span>
        {hint && <span className="text-meta text-muted-foreground truncate">{hint}</span>}
      </span>
    </DropdownMenuItem>
  )
  const choices = [
    compare.older && item(History, t('compare.older'), t('compare.olderHint', { name: compare.older.name }), compare.older.onPick, 'older'),
    compare.other && item(SquareStack, t('compare.other'), t('compare.otherHint'), compare.other, 'other'),
    compare.list && item(ListChecks, t('compare.list'), t('compare.listHint'), compare.list, 'list'),
  ].filter(Boolean)
  return (
    <div role="group" aria-label={t('dock.label')} data-testid="sheet-dock" className="flex items-center gap-0.5">
      {press('select', MousePointer2, t('dock.select'))}
      {press('count', Hash, t('dock.count'))}
      {canComment && press('comment', MessageSquarePlus, t('dock.comment'), commentOnlyCurrent ? tf('review.revisions.older.annotateOnlyCurrent') : null)}
      {choices.length > 0 &&
        menu('compare', Columns2, t('dock.compare'), (
          <>
            <DropdownMenuLabel className="text-meta text-muted-foreground font-medium">{t('compare.title')}</DropdownMenuLabel>
            {choices}
          </>
        ))}
      {menu(
        'layers',
        Layers,
        t('dock.layers'),
        <>
          <DropdownMenuLabel className="text-meta text-muted-foreground font-medium">{t('layers.title')}</DropdownMenuLabel>
          <DropdownMenuCheckboxItem
            checked={layers.rooms}
            disabled={!layers.roomsReady}
            onCheckedChange={(on) => layers.onRooms(on === true)}
            onSelect={(event) => event.preventDefault()}
            data-testid="sheet-layer-rooms"
            data-attr="review-layer-rooms"
            className="items-start py-2"
          >
            <span className="flex min-w-0 flex-col">
              <span className="text-name">{t('layers.rooms')}</span>
              <span className="text-meta text-muted-foreground">{layers.roomsReady ? t('layers.roomsHint') : t('layers.roomsWaiting')}</span>
            </span>
          </DropdownMenuCheckboxItem>
        </>,
        layers.rooms ? 1 : undefined
      )}
      {canAsk && press('ask', Sparkles, t('dock.ask'))}
    </div>
  )
}
