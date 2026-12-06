'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepDetectedRooms, measureOnSheet } from '@/lib/drawing-tape/client'
import type { KeepRoomsRequest, KeepRoomsResponse, MeasureResponse, TapeNoNumber, TapeRooms } from '@/lib/drawing-tape/wire'

export type RoomsPhase = 'idle' | 'detecting' | 'found' | 'refused' | 'failed'
export type RoomsKeep = (documentId: string, body: KeepRoomsRequest, peerId: string | null) => Promise<KeepRoomsResponse>
export type RoomBody = { index: number; body: string }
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
  listed: boolean
  request: () => void
  hide: () => void
  detect: (page: number) => void
  clear: () => void
  keeping: boolean
  keep: (bodies: RoomBody[]) => Promise<KeepRoomsResponse | null>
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
  const [listed, setListed] = useState(false)
  const [keeping, setKeeping] = useState(false)
  const asked = useRef(0)
  const busy = useRef(false)
  const detectedOn = useRef<string | null>(null)

  const detect = useCallback(
    (next: number) => {
      const ask = ++asked.current
      detectedOn.current = documentId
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
    detectedOn.current = null
    setPhase('idle')
    setPage(null)
    setFound(null)
    setRefusal(null)
    setSelected(null)
    setWanted(false)
    setListed(false)
  }, [])

  useEffect(() => clear, [documentId, clear])

  const keep = useCallback(
    async (bodies: RoomBody[]) => {
      if (page === null || !found || detectedOn.current !== documentId || bodies.length === 0 || busy.current) return null
      const rooms = bodies.flatMap(({ index, body }) => {
        const room = found.rooms[index]
        return room ? [{ index, at: room.labelAt, body }] : []
      })
      busy.current = true
      setKeeping(true)
      try {
        const kept = await keepRooms(documentId, { page, versionId: found.versionId ?? null, rooms }, peerId)
        await Promise.resolve()
          .then(afterKeep)
          .catch(() => undefined)
        return kept
      } finally {
        busy.current = false
        setKeeping(false)
      }
    },
    [afterKeep, documentId, found, keepRooms, page, peerId]
  )

  const request = useCallback(() => {
    setWanted(true)
    setListed(true)
  }, [])
  const hide = useCallback(() => {
    setListed(false)
    setSelected(null)
  }, [])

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
      listed,
      request,
      hide,
      detect,
      clear,
      keeping,
      keep,
    }),
    [available, canKeep, phase, page, found, refusal, selected, wanted, listed, request, hide, detect, clear, keeping, keep]
  )
}
