'use client'

import { useMemo, type JSX } from 'react'
import type { JSONContent } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, useEditorState, type ReactNodeViewProps } from '@tiptap/react'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { cn } from '@/lib/utils'
import { blockToMdast } from '../lib/blocks-to-markdown'
import { writeMarkdown } from '../lib/page-syntax'

export function OfficeBlock({ node, editor, getPos }: ReactNodeViewProps): JSX.Element {
  const editing = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const at = getPos()
      if (at === undefined || !current.isEditable) return false
      const { from, to } = current.state.selection
      return from > at && to < at + node.nodeSize
    },
  })
  const rendered = useMemo(() => writeMarkdown(blockToMdast(node.toJSON() as JSONContent)), [node])
  const write = (): void => {
    const at = getPos()
    if (at !== undefined && editor.isEditable) editor.chain().focus().setTextSelection(at + node.nodeSize - 2).run()
  }
  return (
    <NodeViewWrapper className="my-2" data-testid="page-office-block" data-kind={node.attrs.kind} data-editing={editing}>
      {editing ? null : (
        <div
          contentEditable={false}
          className={cn('select-none', editor.isEditable && 'cursor-text')}
          onMouseDown={(event) => {
            if (event.target instanceof Element && event.target.closest('a, button')) return
            event.preventDefault()
            write()
          }}
        >
          <MarkdownRenderer content={rendered} />
        </div>
      )}
      <NodeViewContent className={cn(!editing && 'hidden')} />
    </NodeViewWrapper>
  )
}
