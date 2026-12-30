const ANCHOR_PREFIX = '#message-'

type GoToMessage = (messageId: string, conversationId: string) => void

const threads = new Set<GoToMessage>()

export function messageIdFromHash(hash: string | null | undefined): string | null {
  if (!hash || !hash.startsWith(ANCHOR_PREFIX)) return null
  const id = decodeURIComponent(hash.slice(ANCHOR_PREFIX.length))
  return id.length > 0 ? id : null
}

/** A thread on the page says how it goes to a message; the answer takes that back. */
export function onGoToMessage(go: GoToMessage): () => void {
  threads.add(go)
  return () => {
    threads.delete(go)
  }
}

/** Scrolls the open chat to a message, as a link to it does. */
export function goToMessage(messageId: string, conversationId: string): void {
  for (const go of threads) go(messageId, conversationId)
}

/** A route change within the open chat page fires no hashchange, so whoever pushes such a link says so here. */
export function goToLinkedMessage(href: string): void {
  const link = new URL(href, window.location.origin)
  const messageId = messageIdFromHash(link.hash)
  const conversationId = link.searchParams.get('session')
  if (messageId && conversationId) goToMessage(messageId, conversationId)
}
