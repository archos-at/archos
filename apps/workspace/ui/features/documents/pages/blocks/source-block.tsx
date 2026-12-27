'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { cn } from '@/lib/utils'
import { useFieldText } from '../hooks/use-field-text'
import { deleteRun } from '../lib/block-moves'
import { returnBelow, stepsThroughHistory } from '../lib/leaving-fields'
import { openSketch, sketchStartOf } from '../lib/open-sketch'
import { sourceTextOf, type SourceText } from '../lib/source-text'
import { SELECTED_BLOCK } from './block-frame'

const NOT_DRAWN = /^\s*(?:<|\[[^\]]+\]:)/

const textOf = (value: string): string => sourceTextOf(value).text

export function SourceBlock({ node, editor, selected, getPos, updateAttributes }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const value = String(node.attrs.value)
  const [source, setSource] = useState<SourceText | null>(null)
  const { text, typed, left } = useFieldText(value, textOf)
  const field = useRef<HTMLTextAreaElement>(null)
  const writing = source !== null
  useEffect(() => {
    if (!writing) return
    field.current?.focus({ preventScroll: true })
    field.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [writing])
  const change = (next: string): void => {
    if (!source) return
    const written = source.around(next)
    typed(next, written)
    updateAttributes({ value: written })
  }
  const close = (): number | undefined => {
    setSource(null)
    left()
    const at = getPos()
    if (at === undefined || text.trim() !== '') return at
    deleteRun(editor, { from: at, to: at + node.nodeSize })
    return undefined
  }
  const isSketch = sketchStartOf(node) !== null
  const edit = (): void => {
    const at = getPos()
    if (!isSketch) setSource(sourceTextOf(value))
    else if (at !== undefined) openSketch(editor, { from: at, to: at + node.nodeSize })
  }
  const backToText = (): void => {
    const at = close()
    if (at === undefined) editor.view.focus()
    else returnBelow(editor, at)
  }
  return (
    <NodeViewWrapper
      className={cn('group/source rounded-surface relative my-2', SELECTED_BLOCK)}
      data-selected={selected && editor.isEditable}
      data-testid="page-source-block"
      contentEditable={false}
    >
      {NOT_DRAWN.test(value) ? (
        <pre className="text-muted-foreground bg-desk rounded-surface overflow-x-auto p-3 font-mono text-xs whitespace-pre-wrap">{value}</pre>
      ) : (
        <MarkdownRenderer content={value} />
      )}
      {writing && (
        <Textarea
          ref={field}
          value={text}
          aria-label={t('source.field')}
          className="mt-2 scroll-mb-16 font-mono text-sm"
          rows={Math.min(16, Math.max(3, text.split('\n').length + 1))}
          onChange={(event) => change(event.target.value)}
          onBlur={(event) => {
            if (event.currentTarget !== document.activeElement) close()
          }}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (stepsThroughHistory(editor, event)) return left()
            if (event.key !== 'Escape' && !(event.key === 'Enter' && (event.metaKey || event.ctrlKey))) return
            event.preventDefault()
            backToText()
          }}
        />
      )}
      {editor.isEditable && (
        <div className={cn('p-1', writing ? 'pt-2' : 'absolute top-1 right-1 pointer-coarse:static pointer-coarse:flex pointer-coarse:justify-end')}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className={cn(!writing && 'dark:bg-sheet dark:hover:bg-sheet-hover opacity-0 group-hover/source:opacity-100 group-data-[selected=true]/source:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100')}
            data-attr="page-source-edit"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => (writing ? backToText() : edit())}
          >
            {t(writing ? 'source.done' : isSketch ? 'sketch.edit' : 'source.edit')}
          </Button>
        </div>
      )}
    </NodeViewWrapper>
  )
}
