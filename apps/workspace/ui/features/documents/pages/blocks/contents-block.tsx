'use client'

import type { JSX } from 'react'
import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from '@tiptap/react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { toggleLevel } from '@/lib/text/page-directives'
import { SELECTED_BLOCK } from './block-frame'
import { scrollTravel } from '@/components/motion/reduced-motion'

const INDENT = ['pl-2', 'pl-6', 'pl-10'] as const

export function ContentsBlock({ editor, selected }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const headings = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const found: { at: number; level: number; text: string }[] = []
      current.state.doc.descendants((node, at) => {
        const named = node.type.name === 'heading' ? node : node.type.name === 'toggle' && toggleLevel(node.attrs.level) ? node.firstChild : null
        if (named && named.textContent.trim() !== '') found.push({ at, level: Number(node.attrs.level), text: named.textContent })
        return !node.isTextblock
      })
      return found
    },
  })
  const top = Math.min(...headings.map(({ level }) => level))
  return (
    <NodeViewWrapper className={cn('rounded-control my-2', SELECTED_BLOCK)} data-selected={selected && editor.isEditable} data-testid="page-contents" contentEditable={false}>
      {headings.length === 0 ? (
        <p className="text-muted-foreground px-2 text-sm">{t('contents.empty')}</p>
      ) : (
        <ul className="list-none! pl-0!">
          {headings.map(({ at, level, text }) => (
            <li key={at}>
              <button
                type="button"
                className={cn(
                  'text-muted-foreground hover:text-foreground hover:bg-hover rounded-control block w-full truncate py-1 pr-2 text-left text-sm pointer-coarse:min-h-11',
                  INDENT[Math.min(level - top, INDENT.length - 1)]
                )}
                data-attr="page-contents-jump"
                onClick={() => {
                  const heading = editor.view.nodeDOM(at)
                  if (heading instanceof HTMLElement) heading.scrollIntoView({ block: 'start', behavior: scrollTravel() })
                }}
              >
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </NodeViewWrapper>
  )
}
