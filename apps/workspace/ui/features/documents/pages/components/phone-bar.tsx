'use client'

import { useCallback, useEffect, useRef, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { AtSign, GripVertical, ListIndentDecrease, ListIndentIncrease, Plus, Redo2, Undo2 } from 'lucide-react'
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { useCaretInView } from '../hooks/use-caret-in-view'
import { useQuietTaps } from '../hooks/use-quiet-taps'
import { addLineBelow, offerLinks } from '../lib/block-moves'
import { selectedRun } from '../lib/block-selection'
import { levelSteps, stepLevel } from '../lib/list-levels'
import { offeredSign, withdrawMenu } from '../lib/offered-menu'
import { stepHistory } from '../lib/page-history'
import type { OpenMenuAt } from './block-surface'

/** A second press on the button of a menu closes it. The menu is gone by the time of the click, so its sign is read as the finger comes down. */
function useMenuButtons(editor: Editor): (sign: string, offer: () => void) => void {
  const pressedOver = useRef<string | null>(null)
  useEffect(() => {
    const press = (): void => {
      pressedOver.current = offeredSign(editor)
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  }, [editor])
  return useCallback(
    (sign, offer) => {
      const isItsOwn = pressedOver.current === sign
      pressedOver.current = null
      withdrawMenu(editor)
      if (!isItsOwn) offer()
    },
    [editor]
  )
}

export function PhoneBar({ editor, isMenuOpen, onMenu }: { editor: Editor; isMenuOpen: boolean; onMenu: OpenMenuAt }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  useCaretInView(editor)
  useQuietTaps(editor)
  const pressMenu = useMenuButtons(editor)
  const { focused, canUndo, canRedo, levels } = useEditorState({
    editor,
    selector: ({ editor: current }) => ({ focused: current.isFocused, canUndo: current.can().undo(), canRedo: current.can().redo(), levels: levelSteps(current) }),
  })
  if (!focused && !isMenuOpen) return null
  const addBelow = (): void => {
    const run = selectedRun(editor.state)
    if (run) addLineBelow(editor, run.from)
  }
  return (
    <div className="pointer-events-none sticky bottom-3 z-20 mb-4 hidden justify-center pointer-coarse:flex [@media(height<=31.25rem)]:-bottom-2">
      <Toolbar className="scrollbar-hide pointer-events-auto max-w-full overflow-x-auto *:shrink-0" aria-label={t('handle.bar')} onMouseDown={(event) => event.preventDefault()} data-testid="page-phone-bar">
        <ToolbarButton aria-label={t('handle.add')} data-attr="page-block-add" onClick={() => pressMenu('/', addBelow)}>
          <Plus aria-hidden />
        </ToolbarButton>
        <ToolbarButton aria-label={t('blocks.link.name')} data-attr="page-mention" onClick={() => pressMenu('@', () => offerLinks(editor))}>
          <AtSign aria-hidden />
        </ToolbarButton>
        <ToolbarButton aria-label={t('handle.menu')} aria-haspopup="menu" data-attr="page-block-menu" onClick={(event) => onMenu(event.currentTarget, event.nativeEvent)}>
          <GripVertical aria-hidden />
        </ToolbarButton>
        {levels && (
          <>
            <ToolbarButton aria-label={t('handle.outdent')} data-attr="page-outdent" disabled={!levels.out} onClick={() => stepLevel(editor, 'out')}>
              <ListIndentDecrease aria-hidden />
            </ToolbarButton>
            <ToolbarButton aria-label={t('handle.indent')} data-attr="page-indent" disabled={!levels.in} onClick={() => stepLevel(editor, 'in')}>
              <ListIndentIncrease aria-hidden />
            </ToolbarButton>
          </>
        )}
        <ToolbarButton aria-label={t('toolbar.undo')} data-attr="page-undo" disabled={!canUndo} onClick={() => stepHistory(editor, 'undo')}>
          <Undo2 aria-hidden />
        </ToolbarButton>
        <ToolbarButton aria-label={t('toolbar.redo')} data-attr="page-redo" disabled={!canRedo} onClick={() => stepHistory(editor, 'redo')}>
          <Redo2 aria-hidden />
        </ToolbarButton>
      </Toolbar>
    </div>
  )
}
