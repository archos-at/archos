'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { StoredElement } from '@/lib/plan-drawings/wire'
import { PlanDrawingCanvas } from '@/shared/components/PlanDrawing/plan-drawing'
import { ownOn, type PlanDrawings } from './use-plan-drawings'

type State = 'drawing' | 'saving' | 'failed'

/** The canvas over the stage while somebody draws on `page`, with what ends it. */
export function DrawingStage({ page, drawings, well }: { page: number; drawings: PlanDrawings; well: HTMLElement | null }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [mine] = useState(() => ownOn(drawings.current, page))
  const [state, setState] = useState<State>('drawing')
  const [dirty, setDirty] = useState(false)
  const read = useRef<(() => StoredElement[]) | null>(null)
  const { onOpenChange, question } = useUnsavedEditGuard({ dirty, onOpenChange: drawings.stop })
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent): void => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [dirty])
  const sheet = useCallback(() => well?.querySelector<HTMLElement>(`[data-page="${page}"]`) ?? null, [well, page])
  const scroller = useCallback(() => well?.querySelector<HTMLElement>('[data-testid="pdf-scroll"]') ?? null, [well])
  const onReady = useCallback((elements: () => StoredElement[]) => {
    read.current = elements
  }, [])
  const finish = async (): Promise<void> => {
    if (!dirty) return void onOpenChange(false)
    if (!read.current) return
    setState('saving')
    try {
      await drawings.save(read.current())
    } catch {
      setState('failed')
    }
  }
  const isSaving = state === 'saving'
  return (
    <div
      role="group"
      aria-label={t('preview.drawings.drawOn', { page })}
      data-testid="plan-drawing-stage"
      className="group/drawing absolute inset-0 z-20 has-[.excalidraw--mobile]:flex has-[.excalidraw--mobile]:flex-col"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="h-full min-h-0 group-has-[.excalidraw--mobile]/drawing:flex-1">
        <PlanDrawingCanvas drawings={mine} page={sheet} scroller={scroller} readOnly={isSaving} onReady={onReady} onDirtyChange={setDirty} />
      </div>
      <div
        data-testid="plan-drawing-bar"
        className={cn(
          'bg-popover rounded-surface absolute bottom-16 left-1/2 z-10 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-2 px-3 py-2 shadow-md',
          'group-has-[.excalidraw--mobile]/drawing:static group-has-[.excalidraw--mobile]/drawing:mx-3.5 group-has-[.excalidraw--mobile]/drawing:mb-[max(0.75rem,env(safe-area-inset-bottom))] group-has-[.excalidraw--mobile]/drawing:max-w-none group-has-[.excalidraw--mobile]/drawing:translate-x-0'
        )}
      >
        <span className="mr-2 text-xs group-has-[.excalidraw--mobile]/drawing:mr-auto" aria-live="polite">
          {state === 'failed' ? (
            <span className="text-destructive">{t('preview.drawings.failed')}</span>
          ) : (
            <span className="text-muted-foreground">{t('preview.drawings.drawOn', { page })}</span>
          )}
        </span>
        <Button type="button" variant="ghost" size="sm" disabled={isSaving} onClick={() => onOpenChange(false)} data-attr="plan-drawing-cancel">
          {t('preview.drawings.cancel')}
        </Button>
        <Button type="button" size="sm" disabled={isSaving} onClick={() => void finish()} data-attr="plan-drawing-done">
          {t(isSaving ? 'preview.drawings.saving' : 'preview.drawings.done')}
        </Button>
      </div>
      {question}
    </div>
  )
}
