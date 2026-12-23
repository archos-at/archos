'use client'

import { useMemo, type JSX, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { createParts } from '@ui-sdk/react/primitive'
import { GripVertical, Plus } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { addLineBelow, selectBlocks } from '../lib/block-moves'
import { surfaceBlocks } from '../lib/block-places'
import { blockSurface } from '../lib/block-surface'
import { PAGE_TYPOGRAPHY } from '../lib/page-surface'

const { Root, Handle, Add, Grip, Line, Sweep } = createParts(blockSurface, { root: 'div', handle: 'div', add: 'button', grip: 'button', line: 'div', sweep: 'div' })

export type OpenMenuAt = (anchor: HTMLElement, press?: Event) => void

const CONTROL =
  'text-muted-foreground hover:bg-hover hover:text-foreground flex h-6 items-center justify-center rounded-control transition-colors duration-(--motion-quick) [&_svg]:size-4'

export function BlockSurface({ editor, isMenuOpen, onMenu, children }: { editor: Editor; isMenuOpen: boolean; onMenu: OpenMenuAt; children: ReactNode }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const blocks = useMemo(() => surfaceBlocks(editor, { moved: () => t('block.moved'), typography: PAGE_TYPOGRAPHY }), [editor, t])
  return (
    <Root
      className="relative"
      blocks={blocks}
      isHeld={isMenuOpen}
      onAdd={(run) => addLineBelow(editor, run.from)}
      onGrip={(run, grip, press) => {
        selectBlocks(editor, run)
        onMenu(grip, press)
      }}
    >
      {children}
      <Handle className="group/handle absolute z-10 flex -translate-x-full -translate-y-1/2 items-center pr-1 select-none data-moving:opacity-0 pointer-coarse:hidden" data-testid="page-block-handle">
        <Add className={cn(CONTROL, 'w-6 group-data-narrow/handle:hidden')} aria-label={t('handle.add')} title={t('handle.add')} data-attr="page-block-add" data-testid="page-block-add">
          <Plus aria-hidden />
        </Add>
        <Grip className={cn(CONTROL, 'w-5 cursor-grab touch-none active:cursor-grabbing')} aria-label={t('handle.menu')} title={t('handle.menu')} data-attr="page-block-menu" data-testid="page-block-menu">
          <GripVertical aria-hidden />
        </Grip>
      </Handle>
      <Line className="bg-ring pointer-events-none absolute z-20 rounded-full" data-testid="page-drop-line" />
      <Sweep className="bg-foreground/5 border-foreground/20 pointer-events-none absolute z-20 rounded-sm border" data-testid="page-sweep" />
    </Root>
  )
}
