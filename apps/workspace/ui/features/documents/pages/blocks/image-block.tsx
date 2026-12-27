'use client'

import type { JSX, KeyboardEvent } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PICTURE_DENSITY } from '@/shared/components/SketchDrawing/picture-density'
import { useFieldText } from '../hooks/use-field-text'
import { returnBelow, stepsThroughHistory, writeBelow } from '../lib/leaving-fields'
import { openSketch, sketchStartOf } from '../lib/open-sketch'
import { SELECTED_BLOCK } from './block-frame'

const leaving = ({ key, nativeEvent }: KeyboardEvent): typeof writeBelow | null => (key === 'Escape' ? returnBelow : key === 'Enter' && !nativeEvent.isComposing ? writeBelow : null)

const SAME_ORIGIN = /^\/(?![/\\])/

export function ImageBlock({ node, editor, selected, getPos, updateAttributes }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const src = String(node.attrs.src ?? '')
  const { text: caption, typed, left } = useFieldText(String(node.attrs.alt ?? ''))
  const isSketch = sketchStartOf(node) !== null
  const draw = (): void => {
    const at = getPos()
    if (at !== undefined) openSketch(editor, { from: at, to: at + node.nodeSize })
  }
  return (
    <NodeViewWrapper as="figure" className="my-3" data-testid="page-image" contentEditable={false}>
      <div className={cn('group/image relative w-fit rounded-surface', SELECTED_BLOCK)} data-selected={selected && editor.isEditable} data-drag-handle>
        {SAME_ORIGIN.test(src) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} srcSet={isSketch ? `${src} ${PICTURE_DENSITY}x` : undefined} alt={caption} className="border-base rounded-surface h-auto max-h-[70svh] max-w-full border" />
        ) : (
          <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="text-sm underline underline-offset-4">
            {caption || src}
          </a>
        )}
        {isSketch && editor.isEditable && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="dark:bg-sheet dark:hover:bg-sheet-hover absolute top-2 right-2 opacity-0 group-hover/image:opacity-100 group-data-[selected=true]/image:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
            data-attr="page-sketch-edit"
            onMouseDown={(event) => event.preventDefault()}
            onClick={draw}
          >
            {t('sketch.edit')}
          </Button>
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
