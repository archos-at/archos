import { signInWait } from '@/shared/session/sign-in-wait'
import { isSamePerson, whoIsSignedIn } from '@/shared/session/who-is-signed-in'
import { getConversationsClient, isRightsLost } from '../lib/conversations-client-access'
import { forgetUnsaved, markRefused, settleUnsaved, unsavedChat, type ChatWrite, type NewChat } from '../lib/unsaved-chats'

const RETRY_AFTER_MS = [5_000, 15_000, 30_000, 60_000] as const
const NEVER_ACCEPTED = new Set([400, 413, 422])
const NO_ACCESS_NOW = new Set([403, 404])

interface SaverActions {
  ensure: (conversationId: string, chat: NewChat) => Promise<void>
  lock: (conversationId: string) => void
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

function retryLater(conversationId: string, actions: SaverActions): void {
  const attempt = retries.get(conversationId)?.attempt ?? 0
  const wait = RETRY_AFTER_MS[Math.min(attempt, RETRY_AFTER_MS.length - 1)]
  const timer = setTimeout(() => {
    if (signInWait() !== 'none' || navigator.onLine === false) return
    void saveChat(conversationId, actions)
  }, wait)
  retries.set(conversationId, { attempt: attempt + 1, timer })
}

async function mayRetryAsOwner(conversationId: string): Promise<boolean> {
  const unsaved = unsavedChat(conversationId)
  if (!unsaved?.refused || !unsaved.owner) return true
  return isSamePerson(await whoIsSignedIn(), unsaved.owner)
}

async function saveInOrder(conversationId: string, actions: SaverActions): Promise<void> {
  clearTimeout(retries.get(conversationId)?.timer)
  try {
    if (!(await mayRetryAsOwner(conversationId))) return retryLater(conversationId, actions)
    for (let next = unsavedChat(conversationId); next; next = unsavedChat(conversationId)) {
      const write = next.writes[0]!
      try {
        await actions.ensure(conversationId, next.chat)
        await send(conversationId, write)
      } catch (error) {
        const status = statusOf(error)
        const lostItsMessage = status === 404 && write.kind !== 'message'
        if (status === null || (!NEVER_ACCEPTED.has(status) && !lostItsMessage)) throw error
        console.warn(`[save-chat] The server will not take this ${write.kind}:`, error)
      }
      settleUnsaved(conversationId, write)
    }
    retries.delete(conversationId)
  } catch (error) {
    if (isRightsLost(error)) {
      forgetUnsaved(conversationId)
      actions.lock(conversationId)
      return
    }
    console.warn('[save-chat] Not saved yet, trying again:', error)
    markRefused(conversationId)
    if (!NO_ACCESS_NOW.has(statusOf(error) ?? 0)) retryLater(conversationId, actions)
  }
}

export function saveChat(conversationId: string, actions: SaverActions): Promise<void> {
  const known = running.get(conversationId)
  if (known) return known
  const saving = saveInOrder(conversationId, actions).then(() => {
    running.delete(conversationId)
    if (unsavedChat(conversationId)?.refused === false) return saveChat(conversationId, actions)
  })
  running.set(conversationId, saving)
  return saving
}
