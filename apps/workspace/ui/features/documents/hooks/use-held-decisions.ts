'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useUndoableArchive } from '@/hooks/use-undoable-archive'
import { AnnotationRequestError, updateAnnotation } from '@/lib/annotations/client'
import type { AnnotationView } from '@/lib/annotations/types'
import { reopensAsItWas, type HeldDecision } from '../lib/held-decision'

export interface DecisionOutcome {
  onFailed?: () => void
  /** The decision was sent and cannot be taken back any more. */
  onFinal?: () => void
}

export interface HeldDecisions {
  held: ReadonlyMap<string, HeldDecision>
  holdOn: (annotationId: string) => HeldDecision | undefined
  decide: (annotation: Pick<AnnotationView, 'id' | 'status' | 'doneBy'>, status: HeldDecision['status'], outcome?: DecisionOutcome) => boolean
  undoDecision: (annotationId: string) => void
}

export function useHeldDecisions({
  documentId,
  guard,
  replace,
  write,
}: {
  documentId: string
  guard: <T>(act: () => Promise<T>) => Promise<T>
  replace: (updated: AnnotationView, documentId: string) => unknown
  write: Parameters<typeof updateAnnotation>[3]
}): HeldDecisions {
  const [held, setHeld] = useState<ReadonlyMap<string, HeldDecision>>(new Map())
  const heldRef = useRef(held)
  useEffect(() => {
    heldRef.current = held
  })
  const letGo = useCallback((annotationId: string) => {
    setHeld((current) => {
      if (!current.has(annotationId)) return current
      const next = new Map(current)
      next.delete(annotationId)
      return next
    })
  }, [])
  const sending = useRef(new Set<string>())
  const sent = useRef(new Map<string, HeldDecision>())
  const holdOn = useCallback(
    (annotationId: string) => (sending.current.has(annotationId) ? undefined : heldRef.current.get(annotationId)),
    []
  )
  const setStatus = useCallback(
    async (annotationId: string, decision: HeldDecision): Promise<boolean> => {
      try {
        const { status, expectedStatus } = decision
        const updated = await guard(() => updateAnnotation(decision.documentId, annotationId, { status, expectedStatus }, write))
        replace(updated, decision.documentId)
        return true
      } catch (error) {
        if (!(error instanceof AnnotationRequestError && error.status === 409)) decision.onFailed?.()
        return false
      }
    },
    [guard, replace, write]
  )
  const sendHeld = useCallback(
    async (annotationId: string): Promise<boolean> => {
      const decision = holdOn(annotationId)
      if (!decision) return false
      sending.current.add(annotationId)
      if (decision.onFinal) decision.onFinal()
      else sent.current.set(annotationId, decision)
      try {
        return await setStatus(annotationId, decision)
      } finally {
        sending.current.delete(annotationId)
        letGo(annotationId)
      }
    },
    [holdOn, setStatus, letGo]
  )
  const reopen = useCallback(
    async (annotationId: string) => {
      const decision = sent.current.get(annotationId)
      sent.current.delete(annotationId)
      if (decision) await setStatus(annotationId, { ...decision, status: 'open', expectedStatus: decision.status })
    },
    [setStatus]
  )
  const { request: holdBack, undo: releaseHold } = useUndoableArchive(sendHeld, { takeBack: reopen })

  const decide = useCallback<HeldDecisions['decide']>(
    (annotation, status, { onFailed, onFinal } = {}) => {
      if (heldRef.current.has(annotation.id)) return false
      const decision: HeldDecision = {
        documentId,
        status,
        expectedStatus: annotation.status,
        onFailed,
        onFinal: reopensAsItWas(annotation, status) ? undefined : (onFinal ?? (() => {})),
      }
      heldRef.current = new Map(heldRef.current).set(annotation.id, decision)
      setHeld(heldRef.current)
      holdBack(annotation.id)
      return true
    },
    [documentId, holdBack]
  )
  const undoDecision = useCallback(
    (annotationId: string) => {
      releaseHold(annotationId)
      if (sending.current.has(annotationId)) return
      const next = new Map(heldRef.current)
      next.delete(annotationId)
      heldRef.current = next
      letGo(annotationId)
    },
    [releaseHold, letGo]
  )

  return { held, holdOn, decide, undoDecision }
}
