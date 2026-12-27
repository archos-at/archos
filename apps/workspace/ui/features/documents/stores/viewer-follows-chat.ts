import { useChatStore } from '@/features/chat/store'
import type { ChatStore } from '@/features/chat/types'
import { useFilePreviewStore } from './file-preview-store'

type ChatState = Pick<ChatStore, 'currentConversation' | 'conversations' | 'composerSubject'>

const draftBecameChat = (next: ChatState, previous: ChatState): boolean => {
  if (previous.currentConversation) return false
  const id = next.currentConversation?.id
  return !previous.conversations.some((conversation) => conversation.id === id)
}

function closeLeftBehind(next: ChatState, previous: ChatState): void {
  if (next.currentConversation?.id === previous.currentConversation?.id) return
  const { file, handoff, mode, close } = useFilePreviewStore.getState()
  if (!file || handoff || draftBecameChat(next, previous)) return
  if (next.composerSubject?.resourceId === file.id) return
  const page = new URL(window.location.href)
  if (mode === 'modal' && !page.pathname.includes('/chat')) return
  if (page.searchParams.get('doc') === file.id) return
  close()
}

export const followOpenChat = (): (() => void) => useChatStore.subscribe(closeLeftBehind)
