import { vi } from 'vitest'
import type { ChatStoreWithHydration } from '@/features/chat/store'
import { asStoreState, type DeepPartial, type StoreSelector } from './store-fixtures'

export const useChatStore = vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) => {
  const state: DeepPartial<ChatStoreWithHydration> = {
    currentConversation: null,
    projectId: null,
    patchConversationMessage: vi.fn(),
  }
  return selector ? selector(asStoreState<ChatStoreWithHydration>(state)) : state
})

export const useAuth = () => ({ accessToken: null })
