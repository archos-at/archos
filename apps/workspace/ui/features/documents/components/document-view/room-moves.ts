'use client'

import { useState, useSyncExternalStore } from 'react'
import type { RoomView } from '@/lib/document-rooms/wire'
import { areaWhileMoving, type Place } from '../../lib/plan-rooms'

/** The area of a room while one of its corners moves, before the correction is sent. */
export interface RoomMove {
  room: string
  area: number
}

export interface RoomMoves {
  now: () => RoomMove | null
  hold: (move: RoomMove | null) => void
  watch: (listener: () => void) => () => void
}

function roomMoves(): RoomMoves {
  let held: RoomMove | null = null
  const listeners = new Set<() => void>()
  return {
    now: () => held,
    hold: (move) => {
      if (held?.room === move?.room && held?.area === move?.area) return
      held = move
      for (const listener of listeners) listener()
    },
    watch: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useRoomMoves(): RoomMoves {
  const [moves] = useState(roomMoves)
  return moves
}

const NO_MOVE = (): RoomMove | null => null

export function useMovingArea(moves: RoomMoves, room: string): number | null {
  const move = useSyncExternalStore(moves.watch, moves.now, NO_MOVE)
  return move?.room === room ? move.area : null
}

export function moveOf(room: RoomView, points: readonly Place[]): RoomMove | null {
  const area = areaWhileMoving(room, points)
  return area === null ? null : { room: room.id, area }
}

export function movedMeasurement(room: RoomView, points: readonly Place[]): RoomView['measurement'] {
  const { measurement } = room
  const area = areaWhileMoving(room, points)
  if (!measurement || area === null || measurement.value <= 0) return measurement
  const by = area / measurement.value
  return { ...measurement, value: area, low: measurement.low * by, high: measurement.high * by }
}
