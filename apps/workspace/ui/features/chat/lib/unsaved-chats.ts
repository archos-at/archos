import { useSyncExternalStore } from 'react'
import type { Identity } from '@/shared/session/who-is-signed-in'

export interface UnsavedMessage {
  id: string
  role: string
  content: string
  messageType?: string
  metadata?: unknown
  createdAt?: string
}

export type ChatWrite =
  | { kind: 'message'; message: UnsavedMessage }
  | { kind: 'provenance'; messageId: string; provenance: Record<string, unknown> }
  | { kind: 'stages'; messageId: string; stages: Record<string, unknown> }
  | { kind: 'stopped'; messageId: string; turnId: string; shown: string }

export interface NewChat {
  title?: string
  projectId: string | null
  subjectDocumentId: string | null
  temporary?: boolean
}

export interface UnsavedChat {
  owner: Identity | null
  chat: NewChat
  writes: ChatWrite[]
  refused: boolean
}

const STORAGE_PREFIX = 'chat-unsaved:'

const chats = new Map<string, UnsavedChat>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function keep(conversationId: string, unsaved: UnsavedChat | null): void {
  if (unsaved) chats.set(conversationId, unsaved)
  else chats.delete(conversationId)
  try {
    const key = `${STORAGE_PREFIX}${conversationId}`
    if (unsaved?.owner) localStorage.setItem(key, JSON.stringify(unsaved))
    else localStorage.removeItem(key)
  } catch {
    // A full or blocked storage leaves the writes to this tab alone.
  }
  for (const listener of listeners) listener()
}

export function unsavedChat(conversationId: string): UnsavedChat | undefined {
  return chats.get(conversationId)
}

export function unsavedChatIds(): string[] {
  return [...chats.keys()]
}

export function addUnsaved(conversationId: string, chat: NewChat, write: ChatWrite, owner: Identity | null): void {
  const known = chats.get(conversationId)
  keep(conversationId, {
    owner: known?.owner ?? owner,
    chat,
    writes: [...(known?.writes ?? []), write],
    refused: known?.refused ?? false,
  })
}

export function settleUnsaved(conversationId: string, write: ChatWrite): void {
  const known = chats.get(conversationId)
  if (!known) return
  const writes = known.writes.filter((entry) => entry !== write)
  keep(conversationId, writes.length > 0 ? { ...known, writes } : null)
}

export function markRefused(conversationId: string): void {
  const known = chats.get(conversationId)
  if (known && !known.refused) keep(conversationId, { ...known, refused: true })
}

export function forgetUnsaved(conversationId: string): void {
  if (chats.has(conversationId)) keep(conversationId, null)
}

export function isUnsavedMessage(messageId: string): boolean {
  return [...chats.values()].some(({ writes }) =>
    writes.some((write) => write.kind === 'message' && write.message.id === messageId)
  )
}

function isUnsavedChat(value: unknown): value is UnsavedChat {
  const candidate = value as Partial<UnsavedChat> | null
  return Boolean(candidate?.owner && candidate.chat && Array.isArray(candidate.writes) && candidate.writes.length > 0)
}

export function restoreUnsaved(owner: Identity): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '')
    for (const key of keys) {
      if (!key.startsWith(STORAGE_PREFIX)) continue
      const conversationId = key.slice(STORAGE_PREFIX.length)
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (chats.has(conversationId) || !isUnsavedChat(stored)) continue
      if (stored.owner?.userId !== owner.userId || stored.owner.organizationId !== owner.organizationId) continue
      chats.set(conversationId, { ...stored, refused: true })
    }
  } catch {
    return
  }
  for (const listener of listeners) listener()
}

export function resetUnsaved(): void {
  for (const conversationId of unsavedChatIds()) keep(conversationId, null)
}

export function useIsChatUnsaved(conversationId: string | undefined): boolean {
  const read = (): boolean => conversationId !== undefined && chats.get(conversationId)?.refused === true
  return useSyncExternalStore(subscribe, read, () => false)
}
