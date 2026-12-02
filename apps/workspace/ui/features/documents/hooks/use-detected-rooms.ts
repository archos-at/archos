'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { keepDetectedRooms, measureOnSheet } from '@/lib/drawing-tape/client'
import type { KeepRoomsResponse, MeasureResponse, TapeNoNumber, TapeRooms } from '@/lib/drawing-tape/wire'

export type RoomsPhase = 'idle' | 'detecting' | 'found' | 'refused' | 'failed'
export type RoomsKeep = (
  documentId: string,
  body: { page: number; rooms: { index: number; body: string }[] },
  peerId: string | null
) => Promise<KeepRoomsResponse>
export type RoomsMeasure = (documentId: string, body: { page: number; operation: 'rooms_detected' }) => Promise<MeasureResponse>

export interface DetectedRooms {
  available: boolean
  canKeep: boolean
  phase: RoomsPhase
  page: number | null
  found: TapeRooms | null
  refusal: TapeNoNumber | null
  selected: number | null
  select: (index: number | null) => void
  wanted: boolean
  request: () => void
  detect: (page: number) => void
  clear: () => void
  keeping: boolean
  keep: (bodies: { index: number; body: string }[]) => Promise<KeepRoomsResponse | null>
}

export function useDetectedRooms({
  documentId,
  available,
  canKeep,
  peerId = null,
  afterKeep,
  measure = measureOnSheet,
  keepRooms = keepDetectedRooms,
}: {
  documentId: string
  available: boolean
  canKeep: boolean
  peerId?: string | null
  afterKeep?: () => unknown
  measure?: RoomsMeasure
  keepRooms?: RoomsKeep
}): DetectedRooms {
  const [phase, setPhase] = useState<RoomsPhase>('idle')
  const [page, setPage] = useState<number | null>(null)
  const [found, setFound] = useState<TapeRooms | null>(null)
  const [refusal, setRefusal] = useState<TapeNoNumber | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [wanted, setWanted] = useState(false)
  const [keeping, setKeeping] = useState(false)
  const asked = useRef(0)

  const detect = useCallback(
    (next: number) => {
      const ask = ++asked.current
      setWanted(false)
      setPage(next)
      setPhase('detecting')
      setFound(null)
      setRefusal(null)
      setSelected(null)
      measure(documentId, { page: next, operation: 'rooms_detected' })
        .then((answer) => {
          if (ask !== asked.current) return
          if ('rooms' in answer) {
            setFound(answer.rooms)
            setPhase('found')
            return
          }
          setRefusal('noNumber' in answer ? answer.noNumber : null)
          setPhase('refused')
        })
        .catch(() => {
          if (ask === asked.current) setPhase('failed')
        })
    },
    [documentId, measure]
  )

  const clear = useCallback(() => {
    asked.current += 1
    setPhase('idle')
    setPage(null)
    setFound(null)
    setRefusal(null)
    setSelected(null)
    setWanted(false)
  }, [])

  const keep = useCallback(
    async (bodies: { index: number; body: string }[]) => {
      if (page === null || bodies.length === 0) return null
      setKeeping(true)
      try {
        const kept = await keepRooms(documentId, { page, rooms: bodies }, peerId)
        await afterKeep?.()
        return kept
      } finally {
        setKeeping(false)
      }
    },
    [afterKeep, documentId, keepRooms, page, peerId]
  )

  const request = useCallback(() => setWanted(true), [])

  return useMemo(
    () => ({
      available,
      canKeep,
      phase,
      page,
      found,
      refusal,
      selected,
      select: setSelected,
      wanted,
      request,
      detect,
      clear,
      keeping,
      keep,
    }),
    [available, canKeep, phase, page, found, refusal, selected, wanted, request, detect, clear, keeping, keep]
  )
}
