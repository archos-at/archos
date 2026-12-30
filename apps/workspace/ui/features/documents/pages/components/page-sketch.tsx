'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import type { Editor, JSONContent } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { useEditorState } from '@tiptap/react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { SketchDrawing, type SketchHandle } from '@/shared/components/SketchDrawing/sketch-drawing'
import { closeSketch, openSketchOf, putSketch, SKETCH_TITLE, sketchStartOf, type OpenSketch, type SketchStart } from '../lib/open-sketch'

const BLANK: SketchStart = { elements: [], title: null }
const NOTHING: readonly object[] = []

type Upload = (file: File) => Promise<JSONContent>
type State = 'drawing' | 'saving' | 'failed' | 'unreadable'

function blockUnder({ state }: Editor): PageNode | null {
  const open = openSketchOf(state)
  return open && open.from < open.to ? state.doc.nodeAt(open.from) : null
}

function SketchPad({ editor, open, upload }: { editor: Editor; open: OpenSketch; upload: Upload }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [start] = useState(() => {
    const block = blockUnder(editor)
    return (block && sketchStartOf(block)) ?? BLANK
  })
  const [state, setState] = useState<State>('drawing')
  const [dirty, setDirty] = useState(false)
  const canvas = useRef<SketchHandle | null>(null)
  const isUnsaved = useRef(false)
  const isSettled = useRef(false)
  const { onOpenChange, question } = useUnsavedEditGuard({
    dirty,
    onOpenChange: () => {
      isSettled.current = true
      closeSketch(editor)
    },
  })
  const uploaded = async (picture: Blob): Promise<JSONContent> => upload(new File([picture], `${t('sketch.title')}.png`, { type: 'image/png' }))
  const captionFor = (): string => {
    const written = blockUnder(editor)?.attrs.alt as string | null | undefined
    if ('picture' in start) return written ?? ''
    return t('sketch.caption', { title: start.title ?? t('sketch.title') })
  }

  const finish = async (): Promise<void> => {
    if (!dirty) return void onOpenChange(false)
    if (!canvas.current) return
    setState('saving')
    try {
      const picture = await canvas.current.picture()
      const image = picture && (await uploaded(picture))
      if (isSettled.current || editor.isDestroyed) return
      isSettled.current = true
      putSketch(editor, image && { ...image, attrs: { ...image.attrs, alt: captionFor() || null, title: SKETCH_TITLE } })
    } catch {
      setState('failed')
    }
  }

  const keepBesidePage = useStableCallback(() => {
    if (!isUnsaved.current || isSettled.current) return
    isSettled.current = true
    const name = t('sketch.title')
    void canvas.current
      ?.picture()
      .then(async (picture) => {
        if (!picture) return
        await uploaded(picture)
        toast.warning(t('image.leftBehind.one', { name }))
      })
      .catch(() => toast.error(t('image.failed', { name })))
  })
  useLayoutEffect(() => keepBesidePage, [keepBesidePage])

  useEffect(() => {
    open.host.scrollIntoView({ block: 'nearest' })
  }, [open.host])
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent): void => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [dirty])

  const onReady = useCallback((ready: SketchHandle) => {
    canvas.current = ready
  }, [])
  const onDirtyChange = useCallback((changed: boolean) => {
    isUnsaved.current = changed
    setDirty(changed)
  }, [])
  const onUnreadable = useCallback(() => setState('unreadable'), [])
  const isSaving = state === 'saving'

  return (
    <div
      className="border-ring rounded-surface bg-sheet my-3 overflow-hidden border font-sans text-base leading-normal"
      role="group"
      aria-label={t('sketch.title')}
      data-testid="page-sketch"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="h-[min(70svh,27.5rem)]">
        {state === 'unreadable' ? (
          <p className="text-muted-foreground flex h-full items-center justify-center p-4 text-sm" role="alert">
            {t('sketch.unreadable')}
          </p>
        ) : (
          <SketchDrawing
            initialElements={'elements' in start ? start.elements : NOTHING}
            initialPicture={'picture' in start ? start.picture : undefined}
            onUnreadable={onUnreadable}
            onReady={onReady}
            onDirtyChange={onDirtyChange}
            readOnly={isSaving}
          />
        )}
      </div>
      <div className="border-base flex flex-wrap items-center justify-end gap-2 border-t px-3 py-2">
        <span className="mr-auto text-xs" aria-live="polite">
          <span className={cn('inline-block max-w-full', state === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{t(state === 'failed' ? 'sketch.failed' : 'sketch.note')}</span>
        </span>
        <Button type="button" variant="ghost" size="sm" disabled={isSaving} onClick={() => onOpenChange(false)} data-attr="page-sketch-cancel">
          {t('sketch.cancel')}
        </Button>
        {state !== 'unreadable' && (
          <Button type="button" size="sm" disabled={isSaving} onClick={() => void finish()} data-attr="page-sketch-done">
            {t(isSaving ? 'sketch.saving' : 'sketch.done')}
          </Button>
        )}
      </div>
      {question}
    </div>
  )
}

/** The sketch being drawn on the page, shown right where its picture will stand. */
export function PageSketch({ editor, upload }: { editor: Editor; upload: Upload }): JSX.Element | null {
  const open = useEditorState({ editor, selector: ({ editor: current }) => openSketchOf(current.state), equalityFn: Object.is })
  return open && createPortal(<SketchPad editor={editor} open={open} upload={upload} />, open.host)
}
