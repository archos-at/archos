import { signInWait, subscribeToSignInWait } from '@/shared/session/sign-in-wait'
import { isSamePerson } from '@/shared/session/page-owner'
import { whoIsSignedIn } from '@/shared/session/who-is-signed-in'
import { getConversationsClient, isRightsLost } from './lib/conversations-client-access'
import {
  forgetUnsaved,
  markConfirmed,
  markRefused,
  sendUnsavedWith,
  settleUnsaved,
  unsavedChat,
  unsavedChatIds,
  wasRestored,
  type ChatWrite,
  type NewChat,
} from './lib/unsaved-chats'

const RETRY_AFTER_MS = [5_000, 15_000, 30_000, 60_000] as const
const NEVER_ACCEPTED = new Set([400, 413, 422])
const NO_ACCESS_NOW = new Set([403, 404])

export interface SaverActions {
  ensure: (conversationId: string, chat: NewChat) => Promise<void>
  lock: (conversationId: string) => void
  gone: (conversationId: string, unsavedQuestion: string | null) => void
}

const running = new Map<string, Promise<void>>()
const retries = new Map<string, { attempt: number; timer: ReturnType<typeof setTimeout> }>()

const statusOf = (error: unknown): number | null =>
  error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : null

async function send(conversationId: string, write: ChatWrite): Promise<void> {
  const client = await getConversationsClient()
  switch (write.kind) {
    case 'message':
      await client.createMessage(conversationId, write.message)
      return
    case 'provenance':
      await client.updateMessageProvenance(conversationId, write.messageId, write.provenance)
      return
    case 'stages':
      await client.updateMessageStages(conversationId, write.messageId, write.stages)
      return
    case 'stopped':
      await client.cutStoppedAnswer(conversationId, write.messageId, { turnId: write.turnId, shown: write.shown })
  }
}

function lastUnsavedQuestion(conversationId: string): string | null {
  const questions = (unsavedChat(conversationId)?.writes ?? []).flatMap((write) =>
    write.kind === 'message' && write.message.role === 'user' ? [write.message.content] : []
  )
  return questions.at(-1) ?? null
}

function retryLater(conversationId: string, actions: SaverActions): void {
  const attempt = retries.get(conversationId)?.attempt ?? 0
  const wait = RETRY_AFTER_MS[Math.min(attempt, RETRY_AFTER_MS.length - 1)]
  const timer = setTimeout(() => {
    if (signInWait() !== 'none' || navigator.onLine === false) return
    void saveChat(conversationId, actions)
  }, wait)
  retries.set(conversationId, { attempt: attempt + 1, timer })
}

async function ownerIsSignedIn(conversationId: string): Promise<boolean> {
  const owner = unsavedChat(conversationId)?.owner
  return !owner || isSamePerson(await whoIsSignedIn(), owner)
}

async function maySend(conversationId: string): Promise<boolean> {
  const firstAttempt = !unsavedChat(conversationId)?.refused && !wasRestored(conversationId)
  return firstAttempt || ownerIsSignedIn(conversationId)
}

const isGone = (error: unknown): boolean => error instanceof ChatGoneError

class ChatGoneError extends Error {}

async function saveInOrder(conversationId: string, actions: SaverActions): Promise<void> {
  clearTimeout(retries.get(conversationId)?.timer)
  try {
    if (!(await maySend(conversationId))) {
      markRefused(conversationId)
      return retryLater(conversationId, actions)
    }
    for (;;) {
      const next = unsavedChat(conversationId)
      const write = next?.writes[0]
      if (!next || !write) break
      let confirmed = next.confirmed
      try {
        if (!confirmed) await actions.ensure(conversationId, next.chat)
        confirmed = true
        markConfirmed(conversationId)
        await send(conversationId, write)
        settleUnsaved(conversationId, write, 'saved')
      } catch (error) {
        const status = statusOf(error)
        if (status === 404 && confirmed && write.kind === 'message') throw new ChatGoneError('The server no longer has this chat')
        const lostItsMessage = status === 404 && confirmed
        if (status === null || (!NEVER_ACCEPTED.has(status) && !lostItsMessage)) throw error
        console.warn(`[save-chat] The server will not take this ${write.kind}:`, error)
        settleUnsaved(conversationId, write, write.kind === 'message' ? 'lost-message' : 'dropped')
      }
    }
    retries.delete(conversationId)
  } catch (error) {
    if ((isGone(error) || isRightsLost(error)) && (await ownerIsSignedIn(conversationId))) {
      const question = lastUnsavedQuestion(conversationId)
      forgetUnsaved(conversationId)
      if (isGone(error)) actions.gone(conversationId, question)
      else actions.lock(conversationId)
      return
    }
    console.warn('[save-chat] Not saved yet, trying again:', error)
    markRefused(conversationId)
    if (!NO_ACCESS_NOW.has(statusOf(error) ?? 0)) retryLater(conversationId, actions)
  }
}

function saveChat(conversationId: string, actions: SaverActions): Promise<void> {
  const known = running.get(conversationId)
  if (known) return known
  const saving = saveInOrder(conversationId, actions).then(() => {
    running.delete(conversationId)
    const left = unsavedChat(conversationId)
    if (left && left.writes.length > 0 && !left.refused) return saveChat(conversationId, actions)
  })
  running.set(conversationId, saving)
  return saving
}

export function startChatSaver(actions: SaverActions): () => void {
  const save = (conversationId: string): Promise<void> => saveChat(conversationId, actions)
  const saveWaiting = (): void => {
    if (signInWait() === 'none') for (const id of unsavedChatIds()) void save(id)
  }
  sendUnsavedWith(save)
  window.addEventListener('online', saveWaiting)
  window.addEventListener('focus', saveWaiting)
  const unsubscribe = subscribeToSignInWait(saveWaiting)
  saveWaiting()
  return () => {
    sendUnsavedWith(null)
    window.removeEventListener('online', saveWaiting)
    window.removeEventListener('focus', saveWaiting)
    unsubscribe()
  }
}
