'use client'

import type { JSX, KeyboardEvent } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { useFieldText } from '../hooks/use-field-text'
import { returnBelow, stepsThroughHistory, writeBelow } from '../lib/leaving-fields'
import { SELECTED_BLOCK } from './block-frame'

const leaving = ({ key, nativeEvent }: KeyboardEvent): typeof writeBelow | null => (key === 'Escape' ? returnBelow : key === 'Enter' && !nativeEvent.isComposing ? writeBelow : null)

const SAME_ORIGIN = /^\/(?![/\\])/

export function ImageBlock({ node, editor, selected, getPos, updateAttributes }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const src = String(node.attrs.src ?? '')
  const { text: caption, typed, left } = useFieldText(String(node.attrs.alt ?? ''))
  return (
    <NodeViewWrapper as="figure" className="my-3" data-testid="page-image" contentEditable={false}>
      <div className={cn('w-fit rounded-surface', SELECTED_BLOCK)} data-selected={selected && editor.isEditable} data-drag-handle>
        {SAME_ORIGIN.test(src) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={caption} className="border-base rounded-surface h-auto max-h-[70svh] max-w-full border" />
        ) : (
          <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="text-sm underline underline-offset-4">
            {caption || src}
          </a>
        )}
      </div>
      {editor.isEditable ? (
        <input
          value={caption}
          aria-label={t('image.alt')}
          placeholder={t('image.alt')}
          className="text-muted-foreground placeholder:text-muted-foreground/70 mt-1 w-full bg-transparent text-xs outline-none! pointer-coarse:min-h-11 pointer-coarse:text-base"
          onChange={(event) => {
            typed(event.target.value)
            updateAttributes({ alt: event.target.value || null })
          }}
          onBlur={left}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (stepsThroughHistory(editor, event)) return left()
            const at = getPos()
            const leave = leaving(event)
            if (at === undefined || !leave) return
            event.preventDefault()
            leave(editor, at)
          }}
        />
      ) : (
        caption && <figcaption className="text-muted-foreground mt-1 text-xs">{caption}</figcaption>
      )}
    </NodeViewWrapper>
  )
}
