'use client'

import type { JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { ArrowDown, ArrowUp, BoxSelect, CopyPlus, Repeat2, Trash2 } from 'lucide-react'
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator, MenuShortcut, MenuSub, MenuSubContent, MenuSubTrigger, type MenuController } from '@/components/ui/menu'
import { useModifierLabel } from '@/components/shell/shortcut-keys'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { nameOfRun, runAround, type BlockName } from '../lib/block-around'
import { deleteRun, duplicateRun, mayMove, moveRun, onSelectedRun, selectBlocks, turnRun } from '../lib/block-moves'
import { blocksOf, selectedRun } from '../lib/block-selection'
import { backToText } from '../lib/still-focus'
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

function useBlockName(): (name: BlockName) => string {
  const t = useTranslations(pagesCopy)
  return (name) => (name === 'item' || name === 'columnsBlock' || name === 'several' ? t(`block.names.${name}`) : t(`blocks.${name}.name`))
}

function BlockActionItems({ editor }: { editor: Editor }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const mod = useModifierLabel()
  const wordFor = useBlockName()
  const { mayTurn, name, around, nameAround, mayRise, maySink } = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { state } = current
      const run = selectedRun(state)
      const outer = run && runAround(state.doc, run)
      return {
        mayTurn: mayTurnSelected(current),
        name: run && nameOfRun(state.doc, run),
        around: outer,
        nameAround: outer && nameOfRun(state.doc, outer),
        mayRise: run !== null && mayMove(state, run, -1),
        maySink: run !== null && mayMove(state, run, 1),
      }
    },
  })
  const act = (run: Parameters<typeof onSelectedRun>[0]) => () => {
    onSelectedRun(run)(editor)
  }
  return (
    <MenuGroup>
      {name && <MenuGroupLabel data-testid="page-block-name">{wordFor(name)}</MenuGroupLabel>}
      {around && nameAround && (
        <MenuItem closeOnSelect={false} onSelect={() => selectBlocks(editor, around)} data-attr="page-block-around" data-testid="page-block-around">
          <BoxSelect aria-hidden />
          {t('block.choose', { name: wordFor(nameAround) })}
        </MenuItem>
      )}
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
      <MenuItem disabled={!mayRise} onSelect={act((current, run) => moveRun(current, run, -1))} data-testid="page-block-up">
        <ArrowUp aria-hidden />
        {t('block.up')}
        <MenuShortcut>{`${mod} ⇧ ↑`}</MenuShortcut>
      </MenuItem>
      <MenuItem disabled={!maySink} onSelect={act((current, run) => moveRun(current, run, 1))} data-testid="page-block-down">
        <ArrowDown aria-hidden />
        {t('block.down')}
        <MenuShortcut>{`${mod} ⇧ ↓`}</MenuShortcut>
      </MenuItem>
      <MenuSeparator />
      <MenuItem destructive onSelect={act(deleteRun)} data-testid="page-block-delete">
        <Trash2 aria-hidden />
        {t('block.delete')}
      </MenuItem>
    </MenuGroup>
  )
}

export function BlockActions({ editor, menu, onOpenChange }: { editor: Editor; menu: MenuController; onOpenChange: (open: boolean) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <Menu controller={menu} onOpenChange={onOpenChange}>
      <MenuContent align="start" className="w-56" aria-label={t('handle.menu')} finalFocus={backToText(editor)} data-testid="page-block-actions">
        <BlockActionItems editor={editor} />
      </MenuContent>
    </Menu>
  )
}
