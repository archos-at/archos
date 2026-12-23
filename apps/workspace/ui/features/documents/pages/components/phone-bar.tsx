'use client'

import type { JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { AtSign, GripVertical, Plus, Undo2 } from 'lucide-react'
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { addLineBelow } from '../lib/block-moves'
import { selectedRun } from '../lib/block-selection'
import type { OpenMenuAt } from './block-surface'

export function PhoneBar({ editor, isMenuOpen, onMenu }: { editor: Editor; isMenuOpen: boolean; onMenu: OpenMenuAt }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const { focused, at, canUndo } = useEditorState({
    editor,
    selector: ({ editor: current }) => ({ focused: current.isFocused, at: selectedRun(current.state)?.from ?? null, canUndo: current.can().undo() }),
  })
  if (!focused && !isMenuOpen) return null
  return (
    <div className="pointer-events-none sticky bottom-3 z-20 mb-4 hidden justify-center pointer-coarse:flex">
      <Toolbar className="pointer-events-auto" aria-label={t('handle.bar')} onMouseDown={(event) => event.preventDefault()} data-testid="page-phone-bar">
        <ToolbarButton aria-label={t('handle.add')} data-attr="page-block-add" onClick={() => at !== null && addLineBelow(editor, at)}>
          <Plus aria-hidden />
        </ToolbarButton>
        <ToolbarButton aria-label={t('blocks.link.name')} data-attr="page-mention" onClick={() => editor.chain().focus().insertContent(' @').run()}>
          <AtSign aria-hidden />
        </ToolbarButton>
        <ToolbarButton aria-label={t('handle.menu')} aria-haspopup="menu" data-attr="page-block-menu" onClick={(event) => onMenu(event.currentTarget, event.nativeEvent)}>
          <GripVertical aria-hidden />
        </ToolbarButton>
        <ToolbarButton aria-label={t('agentEdit.undo')} data-attr="page-undo" disabled={!canUndo} onClick={() => editor.chain().focus().undo().run()}>
          <Undo2 aria-hidden />
        </ToolbarButton>
      </Toolbar>
    </div>
  )
}
