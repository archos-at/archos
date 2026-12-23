'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { cn } from '@/lib/utils'
import { SELECTED_BLOCK } from './block-frame'

const FENCE = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n?\1\s*$/
const FORMULA = /^\$\$\n([\s\S]*?)\n?\$\$\s*$/

function innerOf(value: string): { text: string; around: (text: string) => string } {
  const fence = FENCE.exec(value)
  if (fence) return { text: fence[3] ?? '', around: (text) => `${fence[1]}${fence[2]}\n${text}\n${fence[1]}` }
  const formula = FORMULA.exec(value)
  if (formula) return { text: formula[1] ?? '', around: (text) => `$$\n${text}\n$$` }
  return { text: value, around: (text) => text }
}

const NOT_DRAWN = /^\s*(?:<|\[[^\]]+\]:)/

export function SourceBlock({ node, editor, selected, updateAttributes, deleteNode }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const value = String(node.attrs.value)
  const [draft, setDraft] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const writing = draft !== null
  useEffect(() => {
    if (writing) field.current?.focus()
  }, [writing])
  const inner = innerOf(value)
  const change = (text: string): void => {
    setDraft(text)
    updateAttributes({ value: inner.around(text) })
  }
  const finish = (): void => {
    if (draft !== null && draft.trim() === '') deleteNode()
    setDraft(null)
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
          value={draft}
          aria-label={t('source.field')}
          className="mt-2 font-mono text-sm"
          rows={Math.min(16, Math.max(3, draft.split('\n').length + 1))}
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) finish()
          }}
        />
      )}
      {editor.isEditable && (
        <div className={cn('p-1', writing ? 'pt-2' : 'absolute top-1 right-1')}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className={cn(!writing && 'opacity-0 group-hover/source:opacity-100 group-data-[selected=true]/source:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100')}
            data-attr="page-source-edit"
            onClick={() => (writing ? finish() : setDraft(inner.text))}
          >
            {t(writing ? 'source.done' : 'source.edit')}
          </Button>
        </div>
      )}
    </NodeViewWrapper>
  )
}
