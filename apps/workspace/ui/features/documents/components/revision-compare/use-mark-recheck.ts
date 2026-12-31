'use client'

import { useCallback, useEffect, useState } from 'react'
import { listAnnotations, recheckMarks, updateAnnotation } from '@/lib/annotations/client'
import type { AnnotationRecheckResponse, RecheckedMark } from '@/lib/annotations/recheck-wire'
import { isOpenItem } from '@/lib/annotations/types'

export type RecheckState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'none' }
  | { status: 'done'; result: AnnotationRecheckResponse }

export type RecheckAction = 'resolve' | 'carry'
export type MarkOutcome = 'busy' | 'resolved' | 'carried' | 'failed'

export interface MarkRecheck {
  state: RecheckState
  outcomes: ReadonlyMap<string, MarkOutcome>
  act: (mark: RecheckedMark, action: RecheckAction) => Promise<void>
  retry: () => void
}

const CHANGE: Record<RecheckAction, { status: 'resolved' } | { carryToCurrent: true }> = {
  resolve: { status: 'resolved' },
  carry: { carryToCurrent: true },
}

/** Marks stand on a document, so two versions of one have none to look for again. */
export function useMarkRecheck(newerId: string, olderId: string): MarkRecheck {
  const [state, setState] = useState<RecheckState>({ status: newerId === olderId ? 'none' : 'loading' })
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, MarkOutcome>>(() => new Map())
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (newerId === olderId) return
    let live = true
    recheckMarks(newerId, olderId).then(
      (result) => live && setState({ status: 'done', result }),
      async () => {
        const open = await hasOpenMarks(olderId)
        if (live) setState({ status: open ? 'error' : 'none' })
      },
    )
    return () => {
      live = false
    }
  }, [newerId, olderId, attempt])

  const settle = useCallback((id: string, outcome: MarkOutcome) => setOutcomes((known) => new Map(known).set(id, outcome)), [])

  const act = useCallback(
    async (mark: RecheckedMark, action: RecheckAction): Promise<void> => {
      settle(mark.annotationId, 'busy')
      try {
        await updateAnnotation(olderId, mark.annotationId, { ...CHANGE[action], expectedStatus: 'open' })
        settle(mark.annotationId, action === 'resolve' ? 'resolved' : 'carried')
      } catch {
        settle(mark.annotationId, 'failed')
      }
    },
    [olderId, settle],
  )

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((count) => count + 1)
  }, [])

  return { state, outcomes, act, retry }
}

async function hasOpenMarks(documentId: string): Promise<boolean> {
  try {
    const { annotations } = await listAnnotations(documentId)
    return annotations.some(isOpenItem)
  } catch {
    return true
  }
}
