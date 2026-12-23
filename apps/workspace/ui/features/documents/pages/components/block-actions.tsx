'use client'

import type { JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { ArrowDown, ArrowUp, CopyPlus, Repeat2, Trash2 } from 'lucide-react'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuShortcut, MenuSub, MenuSubContent, MenuSubTrigger, type MenuController } from '@/components/ui/menu'
import { useModifierLabel } from '@/components/shell/shortcut-keys'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { deleteRun, duplicateRun, moveRun, onSelectedRun, turnRun } from '../lib/block-moves'
import { blocksOf, selectedRun } from '../lib/block-selection'
import { TURN_INTO, mayTurnInto } from '../lib/turn-into'
import { BLOCK_ICONS } from './block-icons'

export const mayTurnSelected = ({ state }: Editor): boolean => {
  const run = selectedRun(state)
  return run !== null && blocksOf(state.doc, run).every(({ type }) => mayTurnInto(type.name))
}

export function TurnIntoItems({ editor }: { editor: Editor }): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <>
      {TURN_INTO.map((kind) => {
        const Icon = BLOCK_ICONS[kind]
        return (
          <MenuItem key={kind} onSelect={() => onSelectedRun((current, run) => turnRun(current, run, kind))(editor)} data-testid={`page-turn-${kind}`}>
            <Icon aria-hidden />
            {t(`blocks.${kind}.name`)}
          </MenuItem>
        )
      })}
    </>
  )
}

export function BlockActions({ editor, menu, onOpenChange }: { editor: Editor; menu: MenuController; onOpenChange: (open: boolean) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const mod = useModifierLabel()
  const mayTurn = useEditorState({ editor, selector: ({ editor: current }) => mayTurnSelected(current) })
  const act = (run: Parameters<typeof onSelectedRun>[0]) => () => {
    onSelectedRun(run)(editor)
  }
  return (
    <Menu controller={menu} onOpenChange={onOpenChange}>
      <MenuContent align="start" className="w-56" aria-label={t('handle.menu')} finalFocus={() => editor.view.dom} data-testid="page-block-actions">
        {mayTurn && (
          <MenuSub>
            <MenuSubTrigger data-testid="page-block-turn">
              <Repeat2 aria-hidden />
              {t('block.turnInto')}
            </MenuSubTrigger>
            <MenuSubContent>
              <TurnIntoItems editor={editor} />
            </MenuSubContent>
          </MenuSub>
        )}
        <MenuItem onSelect={act(duplicateRun)}>
          <CopyPlus aria-hidden />
          {t('block.duplicate')}
          <MenuShortcut>{`${mod} D`}</MenuShortcut>
        </MenuItem>
        <MenuItem onSelect={act((current, run) => moveRun(current, run, -1))}>
          <ArrowUp aria-hidden />
          {t('block.up')}
          <MenuShortcut>{`${mod} ⇧ ↑`}</MenuShortcut>
        </MenuItem>
        <MenuItem onSelect={act((current, run) => moveRun(current, run, 1))}>
          <ArrowDown aria-hidden />
          {t('block.down')}
          <MenuShortcut>{`${mod} ⇧ ↓`}</MenuShortcut>
        </MenuItem>
        <MenuSeparator />
        <MenuItem destructive onSelect={act(deleteRun)} data-testid="page-block-delete">
          <Trash2 aria-hidden />
          {t('block.delete')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
