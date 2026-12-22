import { useSyncExternalStore } from 'react'
import type { SignedInPerson } from '@/shared/session/who-is-signed-in'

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

export type QueuedWrite = ChatWrite & { key: string }

export interface UnsavedChat {
  owner: SignedInPerson | null
  chat: NewChat
  confirmed: boolean
  writes: QueuedWrite[]
  refused: boolean
  lostMessage: boolean
}

export type UnsavedNote = 'waiting' | 'lost-message'

const STORAGE_PREFIX = 'chat-unsaved:'

const chats = new Map<string, UnsavedChat>()
const onlyInThisTab = new Set<string>()
const restored = new Set<string>()
const listeners = new Set<() => void>()
let sender: ((conversationId: string) => Promise<void>) | null = null

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emit(): void {
  for (const listener of listeners) listener()
}

function stored(conversationId: string): UnsavedChat | undefined {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}${conversationId}`) ?? 'null')
    return isUnsavedChat(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function latest(conversationId: string): UnsavedChat | undefined {
  return onlyInThisTab.has(conversationId) ? chats.get(conversationId) : stored(conversationId)
}

const isErrorCard = (write: ChatWrite): boolean => write.kind === 'message' && write.message.messageType === 'error'

function withoutOldErrorCards(unsaved: UnsavedChat): UnsavedChat {
  if (!unsaved.refused || !unsaved.writes.some(isErrorCard)) return unsaved
  const writes = unsaved.writes.filter((write) => !isErrorCard(write))
  return { ...unsaved, writes, refused: writes.length > 0 }
}

function keep(conversationId: string, unsaved: UnsavedChat | null): void {
  const waiting = unsaved && withoutOldErrorCards(unsaved)
  const next = waiting && (waiting.writes.length > 0 || waiting.lostMessage) ? waiting : null
  if (next) chats.set(conversationId, next)
  else chats.delete(conversationId)
  onlyInThisTab.delete(conversationId)
  try {
    const key = `${STORAGE_PREFIX}${conversationId}`
    if (next?.owner) localStorage.setItem(key, JSON.stringify(next))
    else localStorage.removeItem(key)
    if (next && !next.owner) onlyInThisTab.add(conversationId)
  } catch {
    if (next) onlyInThisTab.add(conversationId)
  }
  emit()
}

export function unsavedChat(conversationId: string): UnsavedChat | undefined {
  return chats.get(conversationId)
}

export function unsavedChatIds(): string[] {
  return [...chats.keys()].filter((id) => (chats.get(id)?.writes.length ?? 0) > 0)
}

export function isOnlyInThisBrowser(conversationId: string): boolean {
  return chats.get(conversationId)?.confirmed === false
}

export function wasRestored(conversationId: string): boolean {
  return restored.has(conversationId)
}

export function addUnsaved(
  conversationId: string,
  chat: NewChat,
  write: ChatWrite,
  { owner, confirmed }: { owner: SignedInPerson | null; confirmed: boolean }
): Promise<void> {
  const known = latest(conversationId)
  keep(conversationId, {
    owner: known?.owner ?? owner,
    chat,
    confirmed: confirmed || known?.confirmed === true,
    writes: [...(known?.writes ?? []), { ...write, key: crypto.randomUUID() }],
    refused: known?.refused ?? false,
    lostMessage: known?.lostMessage ?? false,
  })
  return sender?.(conversationId) ?? Promise.resolve()
}

export function sendUnsavedWith(send: ((conversationId: string) => Promise<void>) | null): void {
  sender = send
}

function change(conversationId: string, to: (known: UnsavedChat) => UnsavedChat): void {
  const known = latest(conversationId)
  if (known) keep(conversationId, to(known))
  else if (chats.delete(conversationId)) emit()
}

export function markConfirmed(conversationId: string): void {
  if (chats.get(conversationId)?.confirmed === false) change(conversationId, (known) => ({ ...known, confirmed: true }))
}

export function settleUnsaved(conversationId: string, { key }: QueuedWrite, outcome: 'saved' | 'lost-message' | 'dropped'): void {
  change(conversationId, (known) => {
    const writes = known.writes.filter((write) => write.key !== key)
    return {
      ...known,
      writes,
      refused: known.refused && writes.length > 0,
      lostMessage: known.lostMessage || outcome === 'lost-message',
    }
  })
}

export function markRefused(conversationId: string): void {
  if (chats.get(conversationId)?.refused === false) change(conversationId, (known) => ({ ...known, refused: true }))
}

export function forgetUnsaved(conversationId: string): void {
  restored.delete(conversationId)
  if (chats.has(conversationId)) keep(conversationId, null)
}

export function isUnsavedMessage(messageId: string): boolean {
  return [...chats.values()].some(({ writes }) =>
    writes.some((write) => write.kind === 'message' && write.message.id === messageId)
  )
}

function isUnsavedChat(value: unknown): value is UnsavedChat {
  const candidate = value as Partial<UnsavedChat> | null
  return Boolean(candidate?.owner && candidate.chat && Array.isArray(candidate.writes))
}

function read(conversationId: string, owner: SignedInPerson): void {
  const found = stored(conversationId)
  if (found?.owner?.userId === owner.userId && found.owner.organizationId === owner.organizationId) {
    if (!chats.has(conversationId)) restored.add(conversationId)
    chats.set(conversationId, found)
  } else if (!onlyInThisTab.has(conversationId)) chats.delete(conversationId)
}

export function restoreUnsaved(owner: SignedInPerson): () => void {
  const idOf = (key: string | null): string | null =>
    key?.startsWith(STORAGE_PREFIX) ? key.slice(STORAGE_PREFIX.length) : null
  try {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    for (const id of keys.map(idOf)) if (id !== null) read(id, owner)
  } catch {
    return () => {}
  }
  emit()
  const fromAnotherTab = ({ key }: StorageEvent): void => {
    const id = idOf(key)
    if (id === null) return
    read(id, owner)
    emit()
  }
  window.addEventListener('storage', fromAnotherTab)
  return () => window.removeEventListener('storage', fromAnotherTab)
}

export function resetUnsaved(): void {
  for (const conversationId of [...chats.keys()]) keep(conversationId, null)
  restored.clear()
}

function noteOn(conversationId: string | undefined): UnsavedNote | null {
  const unsaved = conversationId === undefined ? undefined : chats.get(conversationId)
  if (!unsaved) return null
  if (unsaved.refused) return 'waiting'
  return unsaved.lostMessage ? 'lost-message' : null
}

export function useUnsavedNote(conversationId: string | undefined): UnsavedNote | null {
  return useSyncExternalStore(
    subscribe,
    () => noteOn(conversationId),
    () => null
  )
}
