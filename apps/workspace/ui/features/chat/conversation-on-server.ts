'use client'

import { useSyncExternalStore } from 'react'
import { createListeners } from '@/shared/utils/listeners'

const notOnServer = new Set<string>()
const mintedHere = new Set<string>()
const confirmedAt = new Map<string, number>()
const seenOnServer = new Set<string>()
const { subscribe, emit } = createListeners()

export function markConversationMinted(conversationId: string): void {
  mintedHere.add(conversationId)
  if (notOnServer.has(conversationId)) return
  notOnServer.add(conversationId)
  emit()
}

export function markConversationOnServer(conversationId: string): void {
  seenOnServer.add(conversationId)
  if (!notOnServer.delete(conversationId)) return
  confirmedAt.set(conversationId, Date.now())
  emit()
}

/** This tab opened it, so until a message is sent the server holds nothing this tab lacks. */
export function wasMintedHere(conversationId: string): boolean {
  return mintedHere.has(conversationId)
}

export function isConfirmedOnServer(conversationId: string): boolean {
  return seenOnServer.has(conversationId)
}

export function wasOnServerBefore(conversationId: string, time: number): boolean {
  if (notOnServer.has(conversationId)) return false
  const confirmed = confirmedAt.get(conversationId)
  return confirmed === undefined || confirmed < time
}

export function whenConversationOnServer(conversationId: string, callback: () => void): void {
  if (!notOnServer.has(conversationId)) {
    callback()
    return
  }
  const stop = subscribe(() => {
    if (notOnServer.has(conversationId)) return
    stop()
    callback()
  })
}

export function isConversationOnServer(conversationId: string | null | undefined): boolean {
  return Boolean(conversationId) && !notOnServer.has(conversationId as string)
}

export function useConversationOnServer(conversationId: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isConversationOnServer(conversationId),
    () => isConversationOnServer(conversationId)
  )
}

export function resetConversationsOnServer(): void {
  confirmedAt.clear()
  seenOnServer.clear()
  if (notOnServer.size === 0) return
  notOnServer.clear()
  emit()
}
