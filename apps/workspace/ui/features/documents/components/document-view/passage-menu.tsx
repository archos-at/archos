'use client'

import { useEffect, useState, type JSX } from 'react'
import { Copy, MessageSquarePlus, MessageSquareText } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import type { Passage } from '@/lib/annotations/passage-wire'
import type { FileViewState } from '../../lib/file-view-machine'
import { entriesAt, type MenuEntry } from '../../lib/file-view-menu'
import { focusBack } from '../../lib/menu-focus'
import { selectedPassage, type SelectedPassage } from '../../lib/selected-passage'
import { FileSubmenu } from '../review/review-page-layer/sheet-menu-lines'

/** A right-click on selected words of a text: the passage pill's actions with Kopieren, then the file's own actions. */
export function PassageMenu({
  container,
  documentId,
  view,
  onAsk,
  onMark,
  file,
}: {
  container: HTMLElement | null
  documentId: string
  view: FileViewState
  onAsk: ((passage: { text: string }) => void) | null
  onMark: ((passage: Passage) => void) | null
  file: readonly ActionMenuEntry[]
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const common = useTranslations(commonCopy)
  const [menu, setMenu] = useState<{ x: number; y: number; passage: SelectedPassage; before: Element | null } | null>(null)
  useEffect(() => {
    if (!container) return
    const open = (event: MouseEvent) => {
      const passage = selectedPassage(document.getSelection())
      if (!passage || passage.documentId !== documentId) return
      event.preventDefault()
      const box = container.getBoundingClientRect()
      setMenu({ x: event.clientX - box.left, y: event.clientY - box.top, passage, before: document.activeElement })
    }
    container.addEventListener('contextmenu', open)
    return () => container.removeEventListener('contextmenu', open)
  }, [container, documentId])
  if (!menu) return null
  const { passage } = menu
  const quote = passage.quote
  const acts: Partial<Record<MenuEntry, { icon: JSX.Element; label: string; onSelect: () => void }>> = {
    copy: { icon: <Copy />, label: common('codeBlock.copy'), onSelect: () => void navigator.clipboard?.writeText(passage.text).catch(() => undefined) },
    annotate: {
      icon: <MessageSquarePlus />,
      label: t('preview.frame.annotate'),
      onSelect: () => {
        if (quote) onMark?.(quote)
        document.getSelection()?.removeAllRanges()
      },
    },
    ask: {
      icon: <MessageSquareText />,
      label: t('preview.frame.ask'),
      onSelect: () => {
        onAsk?.({ text: passage.text })
        document.getSelection()?.removeAllRanges()
      },
    },
  }
  const lines = entriesAt(view, 'passage', {
    ...NO_FACTS,
    annotate: Boolean(onMark && quote),
    ask: onAsk !== null,
    file: file.length > 0,
  })
  return (
    <DropdownMenu open onOpenChange={(open) => !open && setMenu(null)} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute size-px" style={{ left: menu.x, top: menu.y }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" sideOffset={2} className="w-64" data-testid="passage-menu" onCloseAutoFocus={focusBack(menu.before)}>
        {lines.map((line, index) => {
          if (line === 'separator') return <DropdownMenuSeparator key={`separator-${index}`} />
          if (line === 'file') return <FileSubmenu key="file" entries={file} />
          if ('heading' in line) {
            return (
              <DropdownMenuLabel key="heading" className="text-muted-foreground truncate text-xs font-medium" data-testid="passage-menu-heading">
                {passage.text}
              </DropdownMenuLabel>
            )
          }
          const act = acts[line.entry]
          return act ? (
            <DropdownMenuItem key={line.entry} onSelect={act.onSelect} data-testid={`passage-menu-${line.entry}`} data-attr={`passage-menu-${line.entry}`}>
              <span aria-hidden className="contents">
                {act.icon}
              </span>
              {act.label}
            </DropdownMenuItem>
          ) : null
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const NO_FACTS = {
  annotate: false,
  measure: false,
  ask: false,
  keepRoom: false,
  countAlike: false,
  copySpot: false,
  takeRoom: false,
  checkScale: false,
  step: false,
  editable: false,
  guests: false,
  delegate: false,
  deletable: false,
  finish: false,
  close: false,
  asNote: false,
  file: false,
}
