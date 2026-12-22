import { startChatSaver } from './chat-saver'
import { useChatStore } from './store'

export function startSavingChats(onOpenChatGone: () => void = () => {}): () => void {
  return startChatSaver({
    ensure: (id, chat) => useChatStore.getState()._createUnsavedChat(id, chat),
    lock: (id) => useChatStore.getState()._lockConversation(id),
    gone: (id, unsavedQuestion) => {
      if (useChatStore.getState()._forgetGoneConversation(id, unsavedQuestion)) onOpenChatGone()
    },
  })
}
