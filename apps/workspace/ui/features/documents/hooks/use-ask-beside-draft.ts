'use client'

import { useMemo } from 'react'
import type { ReviewDraft, ReviewTool } from '../lib/review-types'
import type { useCanvasAsk } from './use-canvas-ask'

type CanvasAsks = ReturnType<typeof useCanvasAsk>

/** The questions to the agent on the sheet: one place is open at a time, so asking or opening one closes the draft. */
export function useAskBesideDraft({
  canvas,
  setDraft,
  askedWith,
  setSelectedId,
  setTool,
}: {
  canvas: CanvasAsks
  setDraft: (draft: ReviewDraft | null) => void
  askedWith: (question: string) => void
  setSelectedId: (annotationId: string | null) => void
  setTool: (tool: ReviewTool) => void
}) {
  return useMemo(
    () => ({
      ...canvas,
      compose: (...args: Parameters<CanvasAsks['compose']>) => {
        setDraft(null)
        setSelectedId(null)
        setTool('select')
        return canvas.compose(...args)
      },
      ask: (input: Parameters<CanvasAsks['ask']>[0]) => {
        if (input.region && !input.replyInThread) {
          askedWith(input.text)
          setSelectedId(null)
        }
        return canvas.ask(input)
      },
      open: (id: string | null) => {
        if (id) {
          setDraft(null)
          setSelectedId(null)
        }
        canvas.open(id)
      },
    }),
    [askedWith, canvas, setDraft, setSelectedId, setTool]
  )
}
