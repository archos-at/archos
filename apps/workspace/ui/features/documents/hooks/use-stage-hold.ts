'use client'

import { useLayoutEffect, useRef, type RefObject } from 'react'
import { contentOf, holdUntilFollowed, lastSightOf, type LastSight } from '@/components/motion/lingering'
import { useFilePreviewStore } from '../stores/file-preview-store'

const STAGE = '[data-testid="file-preview-well"]'
const WAITS = '[data-slot="skeleton"], [aria-busy="true"]'

/** Whether the stage shows its file: nothing in it waits, a drawing has ink and a picture its pixels. */
export function stageShowsFile(stage: HTMLElement): boolean {
  const shown = contentOf(stage)
  if (!shown || shown.matches(WAITS) || shown.querySelector(WAITS)) return false
  if (shown.matches('[data-page-ahead]') || shown.querySelector('[data-page-ahead]')) return shown.querySelector('[data-page-painted]') !== null
  return [shown, ...shown.querySelectorAll('img')].every((element) => !(element instanceof HTMLImageElement) || element.complete)
}

/** A model draws in a canvas that is empty once it is let go, and a foreign page would load again. */
const canBeHeld = (content: Element) =>
  content.querySelector('iframe') === null && (content.querySelector('canvas') === null || content.querySelector('[data-page-painted]') !== null)

/** From one file to the next the stage keeps the last one until the next is drawn, so no empty stage stands between two files. */
export function useStageHold(panelRef: RefObject<HTMLElement | null>, fileId: string | null): void {
  const taken = useRef<{ sight: LastSight; stage: HTMLElement } | null>(null)
  const stillHolds = useRef<() => boolean>(() => false)
  useLayoutEffect(() => {
    if (fileId === null) return
    return useFilePreviewStore.subscribe(({ file: next }) => {
      const stage = panelRef.current?.querySelector<HTMLElement>(STAGE)
      const content = stage && contentOf(stage)
      if (!next || next.id === fileId || !content || stillHolds.current() || !stageShowsFile(stage) || !(content instanceof HTMLElement) || !canBeHeld(content)) return
      taken.current = { sight: lastSightOf(content), stage }
    })
  }, [fileId, panelRef])
  useLayoutEffect(() => {
    const last = taken.current
    taken.current = null
    if (last && fileId !== null) stillHolds.current = holdUntilFollowed(last.sight, last.stage, () => stageShowsFile(last.stage))
  }, [fileId])
}
