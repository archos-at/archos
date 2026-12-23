'use client'

import { useMemo, useState, type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import katex from 'katex'
import { AtSign, FileText, NotebookText } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { readsAsFileName } from '@/lib/documents/display-name'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { isPlainClick } from '@/shared/utils/plain-click'
import { SELECTED_BLOCK } from './block-frame'
import { useDocumentTitle, usePageSurroundings } from './page-context'

const INLINE_LINK = 'decoration-border hover:bg-hover rounded-sm font-medium underline underline-offset-4'

export function DocumentLinkElement({ node, selected }: ReactNodeViewProps): JSX.Element {
  const { openDocument } = usePageSurroundings()
  const href = String(node.attrs.href)
  const title = useDocumentTitle(href, String(node.attrs.label))
  const Icon = readsAsFileName(title) ? FileText : NotebookText
  return (
    <NodeViewWrapper as="span" className={cn('rounded-sm', SELECTED_BLOCK)} data-selected={selected} data-testid="page-document-link">
      <a
        href={href}
        className={INLINE_LINK}
        draggable={false}
        data-attr="page-link-open"
        onClick={(event) => {
          if (!isPlainClick(event)) return
          event.preventDefault()
          openDocument(href)
        }}
      >
        <Icon className="text-muted-foreground mr-1 inline size-3.5 align-[-0.15em]" aria-hidden />
        {title}
      </a>
    </NodeViewWrapper>
  )
}

export function PersonElement({ node, selected }: ReactNodeViewProps): JSX.Element {
  return (
    <NodeViewWrapper as="span" className={cn('bg-desk rounded-sm px-1 py-0.5 font-medium', SELECTED_BLOCK)} data-selected={selected} data-testid="page-person">
      <AtSign className="text-muted-foreground mr-0.5 inline size-3.5 align-[-0.15em]" aria-hidden />
      {String(node.attrs.label)}
    </NodeViewWrapper>
  )
}

const typeset = (value: string): string => katex.renderToString(value, { throwOnError: false, output: 'htmlAndMathml' })

export function InlineMathElement({ node, editor, selected, updateAttributes, deleteNode }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const value = String(node.attrs.value)
  const [open, setOpen] = useState(value === '')
  const html = useMemo(() => typeset(value || '\\square'), [value])
  return (
    <NodeViewWrapper as="span" data-testid="page-inline-math">
      <Popover
        open={open && editor.isEditable}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next && value.trim() === '') deleteNode()
        }}
      >
        <PopoverAnchor asChild>
          <button
            type="button"
            className={cn('rounded-sm', editor.isEditable && 'hover:bg-hover', SELECTED_BLOCK)}
            data-selected={selected}
            data-attr="page-formula-edit"
            disabled={!editor.isEditable}
            onClick={() => setOpen(true)}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </PopoverAnchor>
        <PopoverContent className="w-80 p-2" align="start">
          <Input
            autoFocus
            value={value}
            aria-label={t('source.field')}
            className="font-mono text-sm"
            onChange={(event) => updateAttributes({ value: event.target.value })}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key !== 'Enter') return
              event.preventDefault()
              setOpen(false)
              editor.commands.focus()
            }}
          />
        </PopoverContent>
      </Popover>
    </NodeViewWrapper>
  )
}

const OWN_MARK = /^:[a-z]/

export function RawInlineElement({ node, selected }: ReactNodeViewProps): JSX.Element {
  const value = String(node.attrs.value)
  return (
    <NodeViewWrapper as="span" className={cn('rounded-sm', SELECTED_BLOCK)} data-selected={selected} data-testid="page-raw-inline">
      {OWN_MARK.test(value) ? (
        <MarkdownRenderer content={value} className="inline [&_p]:mb-0 [&_p]:inline" />
      ) : (
        <span className="text-muted-foreground font-mono text-[0.85em]">{value}</span>
      )}
    </NodeViewWrapper>
  )
}
