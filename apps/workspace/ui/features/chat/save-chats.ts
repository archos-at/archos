import { startChatSaver } from './chat-saver'
import { useChatStore } from './store'

export function startSavingChats(): () => void {
  return startChatSaver({
    ensure: (id, chat) => useChatStore.getState()._createUnsavedChat(id, chat),
    lock: (id) => useChatStore.getState()._lockConversation(id),
    gone: (id) => useChatStore.getState()._forgetGoneConversation(id),
  })
}
