import { useEffect, useSyncExternalStore } from 'react'
import { useChatStore } from './store'
import { SAID_MESSAGE_TYPES } from './lib/turn-selectors'

const subscribeToVisibility = (onChange: () => void): (() => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

/** A shared chat reports how far it was read itself, so only its place on the screen is kept here. */
export function useReadOnScreen(shared: boolean): void {
  const visible = useSyncExternalStore(subscribeToVisibility, () => document.visibilityState !== 'hidden', () => true)
  const openId = useChatStore((s) => (s.currentConversation?.contentLocked ? null : (s.currentConversation?.id ?? null)))
  const onScreen = visible ? openId : null
  const heard = useChatStore((s) => {
    if (s.isStreaming) return null
    const last = s.currentConversation?.messages.findLast((message) => SAID_MESSAGE_TYPES.has(message.messageType ?? ''))
    return last && last.role !== 'user' ? last.id : null
  })
  const showChat = useChatStore((s) => s.showChat)
  const keepReadMark = useChatStore((s) => s.keepReadMark)

  useEffect(() => {
    showChat(onScreen)
    return () => showChat(null)
  }, [onScreen, showChat])

  useEffect(() => {
    if (onScreen && heard && !shared) keepReadMark(onScreen, heard)
  }, [onScreen, heard, shared, keepReadMark])
}
