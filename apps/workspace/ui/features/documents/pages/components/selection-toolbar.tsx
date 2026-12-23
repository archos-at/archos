'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { useEditorState } from '@tiptap/react'
import { Bold, Check, ChevronDown, Code, Italic, Link2, MessageSquarePlus, MessageSquareText, Strikethrough, Unlink } from 'lucide-react'
import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu'
import { Toolbar, ToolbarButton, ToolbarInput, ToolbarPopover, ToolbarSeparator, ToolbarToggle } from '@/components/ui/toolbar'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { useCoarsePointer } from '../../hooks/use-coarse-pointer'
import type { Passage } from '@/lib/annotations/passage-wire'
import { BlockSelection } from '../lib/block-selection'
import { quoteAt, wordsOf } from '../lib/page-words'
import type { TurnInto } from '../lib/turn-into'
import { mayTurnSelected, TurnIntoItems } from './block-actions'

const MARKS = [
  { mark: 'bold', icon: Bold },
  { mark: 'italic', icon: Italic },
  { mark: 'strike', icon: Strikethrough },
  { mark: 'code', icon: Code },
] as const

const linkOf = (raw: string): string | null => {
  const value = raw.trim()
  if (value === '') return null
  if (/^\/(?![/\\])/.test(value)) return value
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`
  return /^(?:https?:|mailto:|tel:)/i.test(withScheme) ? withScheme : null
}

function currentKind(editor: Editor): TurnInto {
  for (const level of [1, 2, 3] as const) if (editor.isActive('heading', { level })) return `heading${level}`
  for (const list of ['taskList', 'bulletList', 'orderedList'] as const) if (editor.isActive(list)) return list
  if (editor.isActive('codeBlock')) return 'code'
  if (editor.isActive('toggleSummary')) return 'toggle'
  if (editor.isActive('blockquote')) return 'quote'
  if (editor.isActive('callout')) return 'callout'
  return 'paragraph'
}

function useSelectingText(editor: Editor): boolean {
  const [pressed, setPressed] = useState(false)
  useEffect(() => {
    const press = (event: PointerEvent): void => setPressed(editor.view.dom.contains(event.target as Node | null))
    const release = (): void => setPressed(false)
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('pointerup', release, true)
    document.addEventListener('pointercancel', release, true)
    return () => {
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('pointerup', release, true)
      document.removeEventListener('pointercancel', release, true)
    }
  }, [editor])
  return pressed
}

function useReadersSelection(editor: Editor): boolean {
  const [selects, setSelects] = useState(false)
  useEffect(() => {
    const look = (): void => {
      const selection = document.getSelection()
      setSelects(selection !== null && !selection.isCollapsed && !editor.isDestroyed && editor.view.dom.contains(selection.anchorNode))
    }
    document.addEventListener('selectionchange', look)
    return () => document.removeEventListener('selectionchange', look)
  }, [editor])
  return selects
}

export interface PassageActs {
  readonly onMark: ((passage: Passage) => void) | null
  readonly onAsk: ((passage: { text: string }) => void) | null
}

export function SelectionToolbar({ editor, onMark, onAsk }: { editor: Editor } & PassageActs): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const files = useTranslations(filesCopy)
  const isTouch = useCoarsePointer()
  const reads = useReadersSelection(editor)
  const pressed = useSelectingText(editor)
  const [linking, setLinking] = useState<string | null>(null)
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { selection } = current.state
      const text = !selection.empty && !(selection instanceof NodeSelection || selection instanceof CellSelection || selection instanceof BlockSelection) && current.state.doc.textBetween(selection.from, selection.to, ' ').trim() !== ''
      return {
        text,
        formats: current.isEditable && !current.isActive('codeBlock'),
        isWriting: current.isEditable,
        isFocused: current.isFocused,
        from: selection.from,
        to: selection.to,
        kind: currentKind(current),
        turns: mayTurnSelected(current),
        bold: current.isActive('bold'),
        italic: current.isActive('italic'),
        strike: current.isActive('strike'),
        code: current.isActive('code'),
        link: (current.getAttributes('link').href as string | undefined) ?? null,
      }
    },
  })
  const { from, to } = state
  const offers = state.formats || onMark !== null || onAsk !== null
  const shown = (state.text && offers && !pressed && (state.isWriting ? state.isFocused : reads)) || linking !== null
  useEffect(() => setLinking(null), [from, to])
  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => {
        const size = editor.state.doc.content.size
        const start = editor.view.coordsAtPos(Math.min(from, size))
        const end = editor.view.coordsAtPos(Math.min(to, size), -1)
        const oneLine = Math.abs(start.top - end.top) < 4
        return new DOMRect(start.left, start.top, oneLine ? end.left - start.left : 0, end.bottom - start.top)
      },
    }),
    [editor, from, to]
  )
  if (!shown) return null
  const setLink = (): void => {
    const href = linkOf(linking ?? '')
    const chain = editor.chain().focus().extendMarkRange('link')
    if (href) chain.setLink({ href }).run()
    else chain.unsetLink().run()
    setLinking(null)
  }
  const removeLink = (): void => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    setLinking(null)
  }
  const withPassage = (act: (passage: Passage) => void) => (): void => {
    const passage = quoteAt(wordsOf(editor.state.doc), { from, to })
    if (passage) act(passage)
  }
  return (
    <ToolbarPopover anchor={anchor} label={t('toolbar.label')} side={isTouch ? 'bottom' : 'top'}>
      <Toolbar
        aria-label={t('toolbar.label')}
        className="max-w-[calc(100vw-1rem)] flex-wrap"
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
        }}
        data-testid="page-selection-toolbar"
      >
        {linking !== null ? (
          <>
            <ToolbarInput
              autoFocus
              value={linking}
              aria-label={t('toolbar.linkField')}
              placeholder="https://"
              className="w-56"
              onChange={(event) => setLinking(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  setLink()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setLinking(null)
                  editor.commands.focus()
                }
              }}
            />
            <ToolbarButton aria-label={t('toolbar.linkApply')} title={t('toolbar.linkApply')} data-attr="page-link-apply" onClick={setLink}>
              <Check aria-hidden />
            </ToolbarButton>
            {state.link && (
              <ToolbarButton aria-label={t('toolbar.linkRemove')} title={t('toolbar.linkRemove')} data-attr="page-link-remove" onClick={removeLink}>
                <Unlink aria-hidden />
              </ToolbarButton>
            )}
          </>
        ) : (
          <>
            {state.formats && (
              <>
                {state.turns && (
                  <>
                    <Menu>
                      <ToolbarButton word render={<MenuTrigger />} data-attr="page-turn-into" data-testid="page-turn-into">
                        {t(`blocks.${state.kind}.name`)}
                        <ChevronDown className="size-3" aria-hidden />
                      </ToolbarButton>
                      <MenuContent align="start" aria-label={t('block.turnInto')} finalFocus={() => editor.view.dom}>
                        <TurnIntoItems editor={editor} />
                      </MenuContent>
                    </Menu>
                    <ToolbarSeparator />
                  </>
                )}
                {MARKS.map(({ mark, icon: Icon }) => (
                  <ToolbarToggle
                    key={mark}
                    pressed={state[mark]}
                    aria-label={t(`toolbar.${mark}`)}
                    title={t(`toolbar.${mark}`)}
                    data-attr={`page-format-${mark}`}
                    onPressedChange={() => editor.chain().focus().toggleMark(mark).run()}
                  >
                    <Icon aria-hidden />
                  </ToolbarToggle>
                ))}
                <ToolbarToggle pressed={state.link !== null} aria-label={t('toolbar.link')} title={t('toolbar.link')} data-attr="page-link" onPressedChange={() => setLinking(state.link ?? '')}>
                  <Link2 aria-hidden />
                </ToolbarToggle>
              </>
            )}
            {state.formats && (onMark || onAsk) && <ToolbarSeparator className="max-sm:hidden" />}
            {onMark && (
              <ToolbarButton word data-attr="page-annotate" data-testid="page-annotate" onClick={withPassage(onMark)}>
                <MessageSquarePlus aria-hidden />
                {files('preview.frame.annotate')}
              </ToolbarButton>
            )}
            {onAsk && (
              <ToolbarButton word data-attr="page-ask" data-testid="page-ask" onClick={withPassage(({ exact }) => onAsk({ text: exact }))}>
                <MessageSquareText aria-hidden />
                {files('preview.frame.ask')}
              </ToolbarButton>
            )}
          </>
        )}
      </Toolbar>
    </ToolbarPopover>
  )
}
