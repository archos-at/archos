'use client'

import { useCallback } from 'react'
import { sameValue } from '@/lib/utils/same-value'
import { roomCompanyOf, type RoomCompany } from '../lib/review-peers'
import { useRoomSelector, type DocumentRoom, type RoomPeerState } from './use-document-room'

export const useRoomCompany = (room: Pick<DocumentRoom, 'peers' | 'self'>): RoomCompany => {
  const selfUserId = room.self?.userId ?? null
  const select = useCallback((peers: readonly RoomPeerState[]) => roomCompanyOf(peers, selfUserId), [selfUserId])
  return useRoomSelector(room, select, sameValue)
}
