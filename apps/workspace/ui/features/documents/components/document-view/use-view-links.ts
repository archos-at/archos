import { useEffect, useRef } from 'react'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { registerCanvasBeside } from '@/shared/canvas-beside'
import type { ViewerTarget } from '../../stores/file-preview-store'
import { citedFocus } from './plan-answer'
import type { PlanMarks } from './use-plan-marks'

export function useViewerTargetShown(
  viewerTarget: ViewerTarget | null,
  showPage: (page: number) => void,
  look: PlanMarks['look']
): void {
  const key = viewerTarget?.key ?? null
  const page = viewerTarget?.page ?? null
  const showTarget = useStableCallback(showPage)
  useEffect(() => {
    if (key !== null && page !== null) showTarget(page)
  }, [key, page, showTarget])
  const regions = useRef(viewerTarget?.regions ?? null)
  regions.current = viewerTarget?.regions ?? null
  useEffect(() => {
    const cited = regions.current
    if (key === null || page === null || !cited) return
    const focus = citedFocus(page, cited, `cited:${key}`)
    if (focus) look(focus, focus.key)
  }, [key, page, look])
}

export function useCanvasBeside(active: boolean, file: { id: string; filename: string }, stepBack: (from: 'chat') => boolean): void {
  const stepBackNow = useRef(stepBack)
  useEffect(() => {
    stepBackNow.current = stepBack
  })
  useEffect(
    () =>
      active ? registerCanvasBeside({ documentId: file.id, fileName: file.filename, stepBack: () => stepBackNow.current('chat') }) : undefined,
    [active, file.id, file.filename]
  )
}
