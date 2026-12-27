'use client'

import { useRef, useState, type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { AtSign, FileText } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { readsAsFileName } from '@/lib/documents/display-name'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { isPlainClick } from '@/shared/utils/plain-click'
import { PageIcon } from '../components/page-icon'
import { useFieldText } from '../hooks/use-field-text'
import { stepsThroughHistory } from '../lib/leaving-fields'
import { SELECTED_BLOCK } from './block-frame'
import { Formula } from './formula'
import { useDocumentIcon, useDocumentTitle, usePageSurroundings } from './page-context'

const INLINE_LINK = 'decoration-foreground/40 hover:bg-hover hover:decoration-foreground rounded-sm font-medium underline underline-offset-4'

export function DocumentLinkElement({ node, selected }: ReactNodeViewProps): JSX.Element {
  const { openDocument } = usePageSurroundings()
  const href = String(node.attrs.href)
  const title = useDocumentTitle(href, String(node.attrs.label))
  const icon = useDocumentIcon(href)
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
        {readsAsFileName(title) ? (
          <FileText className="text-muted-foreground mr-1 inline size-3.5 align-[-0.15em]" aria-hidden />
        ) : (
          <PageIcon icon={icon} className="mr-1 inline size-3.5 align-[-0.15em]" />
        )}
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

export function InlineMathElement({ node, editor, selected, getPos, updateAttributes, deleteNode }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const value = String(node.attrs.value)
  const { text, typed, left } = useFieldText(value)
  const [open, setOpen] = useState(value === '')
  const isLeftByKey = useRef(false)
  const close = (): void => {
    setOpen(false)
    if (value.trim() === '') deleteNode()
  }
  const backToText = (): void => {
    const at = getPos()
    if (at !== undefined) editor.commands.setTextSelection(at + node.nodeSize)
    editor.view.focus()
  }
  return (
    <NodeViewWrapper as="span" data-testid="page-inline-math">
      <Popover
        open={open && editor.isEditable}
        onOpenChange={(next) => {
          if (next) setOpen(true)
          else close()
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
          >
            <Formula value={value} />
          </button>
        </PopoverAnchor>
        <PopoverContent
          className="w-80 p-2"
          align="start"
          onEscapeKeyDown={() => (isLeftByKey.current = true)}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (isLeftByKey.current) backToText()
            isLeftByKey.current = false
          }}
        >
          <Input
            autoFocus
            value={text}
            aria-label={t('source.field')}
            className="font-mono text-sm"
            onChange={(event) => {
              typed(event.target.value)
              updateAttributes({ value: event.target.value })
            }}
            onBlur={left}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (stepsThroughHistory(editor, event)) return left()
              if (event.key !== 'Enter') return
              event.preventDefault()
              isLeftByKey.current = true
              close()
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
