'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { AnnotationRequestError, getAnnotation, listAnnotations } from '@/lib/annotations/client'
import { compareAnnotations, type AnnotationView } from '@/lib/annotations/types'
import type { ReviewDraft } from '../lib/review-types'
import type { DocumentRoom } from './use-document-room'

export const HINT_READ_ONE_BY_ONE = 8
const NOTHING_LISTED: readonly AnnotationView[] = []

export function useAnnotationList({
  enabled,
  documentId,
  room,
  setDraft,
  setSelectedId,
}: {
  enabled: boolean
  documentId: string
  room: DocumentRoom
  setDraft: Dispatch<SetStateAction<ReviewDraft | null>>
  setSelectedId: Dispatch<SetStateAction<string | null>>
}) {
  const [readLoad, setLoad] = useState<'loading' | 'ready' | 'error'>('loading')
  const [listedFor, setListedFor] = useState<string | null>(null)
  const load = readLoad === 'ready' && listedFor !== documentId ? 'loading' : readLoad
  const [stored, setAnnotations] = useState<AnnotationView[]>([])
  const [canAnnotate, setCanAnnotate] = useState(false)
  const [canMeasure, setCanMeasure] = useState(false)
  const [measureNeedsPdf, setMeasureNeedsPdf] = useState(false)
  const [agentWakes, setAgentWakes] = useState(false)
  const [canInvite, setCanInvite] = useState(false)
  const [canMeet, setCanMeet] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const reads = useRef({ documentId, listedFor: null as string | null, list: 0, mark: new Map<string, number>() })
  reads.current.documentId = documentId
  const bumpMark = useCallback((annotationId: string) => {
    const next = (reads.current.mark.get(annotationId) ?? 0) + 1
    reads.current.mark.set(annotationId, next)
    return next
  }, [])

  const fetchList = useCallback(async () => {
    const ticket = ++reads.current.list
    const result = await listAnnotations(documentId)
    if (reads.current.documentId !== documentId || reads.current.list !== ticket) return result.annotations
    setAnnotations(result.annotations)
    setCanAnnotate(result.canAnnotate)
    setCanMeasure(result.canMeasure ?? false)
    reads.current.listedFor = documentId
    setMeasureNeedsPdf(result.measureNeedsPdf ?? false)
    setAgentWakes(result.pilotiWakes)
    setCanInvite(result.canInvite ?? false)
    setCanMeet(result.canMeet ?? false)
    setListedFor(documentId)
    setLoad('ready')
    return result.annotations
  }, [documentId])

  useEffect(() => {
    if (!enabled) return
    setLoad('loading')
    setDraft(null)
    setSelectedId(null)
    fetchList().catch(() => setLoad('error'))
  }, [enabled, fetchList, attempt])

  const replace = useCallback((next: AnnotationView | readonly AnnotationView[], on: string): boolean => {
    if (reads.current.documentId !== on || reads.current.listedFor !== on) return false
    const fresh: readonly AnnotationView[] = 'id' in next ? [next] : next
    const ids = new Set(fresh.map((annotation) => annotation.id))
    setAnnotations((current) => [...current.filter((annotation) => !ids.has(annotation.id)), ...fresh].sort(compareAnnotations))
    return true
  }, [])
  const drop = useCallback(
    (annotationId: string) => {
      bumpMark(annotationId)
      setAnnotations((current) => current.filter((annotation) => annotation.id !== annotationId))
      setSelectedId((current) => (current === annotationId ? null : current))
    },
    [bumpMark]
  )

  const { onAnnotationsChanged, peerId } = room
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    let named = new Set<string>()
    let live = true
    const readNamed = () => {
      timer = null
      const ids = [...named]
      named = new Set()
      if (ids.length > HINT_READ_ONE_BY_ONE) {
        void fetchList().catch(() => {})
        return
      }
      for (const id of ids) {
        const ticket = bumpMark(id)
        const list = reads.current.list
        const current = () => live && reads.current.mark.get(id) === ticket && reads.current.list === list
        getAnnotation(documentId, id)
          .then((fresh) => {
            if (current()) replace(fresh, documentId)
          })
          .catch((error: unknown) => {
            if (current() && error instanceof AnnotationRequestError && error.status === 404) drop(id)
          })
      }
    }
    const unsubscribe = onAnnotationsChanged((event) => {
      if (event.actor.peerId && event.actor.peerId === peerId) return
      for (const id of event.annotationIds) named.add(id)
      if (timer) clearTimeout(timer)
      timer = setTimeout(readNamed, 120)
    })
    return () => {
      live = false
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [enabled, onAnnotationsChanged, peerId, fetchList, documentId, replace, drop, bumpMark])

  const { status: roomStatus } = room
  const wasLive = useRef(roomStatus === 'live')
  const everLive = useRef(roomStatus === 'live')
  useEffect(() => {
    const live = roomStatus === 'live'
    const back = live && !wasLive.current && everLive.current
    wasLive.current = live
    everLive.current ||= live
    if (enabled && back) void fetchList().catch(() => {})
  }, [enabled, roomStatus, fetchList])
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchList().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [enabled, fetchList])

  const listed = listedFor === documentId
  return {
    load,
    stored: listed ? stored : NOTHING_LISTED,
    setAnnotations,
    canAnnotate: listed && canAnnotate,
    canMeasure: listed && canMeasure,
    measureNeedsPdf: listed && measureNeedsPdf,
    pilotiWakes: listed && agentWakes,
    canInvite: listed && canInvite,
    canMeet: listed && canMeet,
    setAttempt,
    replace,
    drop,
    fetchList,
  }
}
